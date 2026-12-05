import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import {
  bootstrapInitialAdmin,
  BootstrapAdminResponse,
  loginWithCredentials,
} from '../services/authService';
import { useAppStore } from '../store/useAppStore';
import { toPersianDigits } from '../utils/jalali';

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

export const LoginPage: React.FC = () => {
  const { bootstrapRequired, settings, completeAuthSession, addToast } = useAppStore();

  // Standard login fields (strictly 2 fields)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  // Initial admin bootstrap state
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminDisplayName, setAdminDisplayName] = useState('مدیر سامانه RCG');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [createTestUser, setCreateTestUser] = useState(true);
  const [bootstrapDone, setBootstrapDone] = useState<BootstrapAdminResponse | null>(null);
  const [copiedTest, setCopiedTest] = useState(false);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const t = setInterval(() => {
      setLockoutSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockoutSeconds]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError('نام کاربری یا رمز عبور اشتباه است');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithCredentials(username.trim(), password);
      await completeAuthSession(res.user, res.token);
      addToast(`خوش آمدید، ${res.user.displayName}`, 'success');
    } catch (err) {
      const typed = err as Error & { status?: number; retryAfterSeconds?: number };
      if (typed.status === 429 && typed.retryAfterSeconds) {
        setLockoutSeconds(typed.retryAfterSeconds);
      }
      setError(typed.message || 'نام کاربری یا رمز عبور اشتباه است');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!adminUsername.trim()) {
      setError('نام کاربری مدیر الزامی است.');
      return;
    }
    if (adminPassword.length < 6) {
      setError('رمز عبور مدیر باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (adminPassword !== adminPasswordConfirm) {
      setError('تکرار رمز عبور با رمز عبور واردشده یکسان نیست.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await bootstrapInitialAdmin({
        username: adminUsername.trim(),
        displayName: adminDisplayName.trim() || 'مدیر سامانه RCG',
        password: adminPassword,
        createTestUser,
      });

      if (res.testUserCredentials) {
        setBootstrapDone(res);
      } else {
        await completeAuthSession(res.user, res.token);
        addToast('حساب مدیر سامانه ایجاد شد و وارد داشبورد شدید.', 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در راه‌اندازی حساب مدیر');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyTestCredentials = async () => {
    if (!bootstrapDone?.testUserCredentials) return;
    const { username: u, password: p } = bootstrapDone.testUserCredentials;
    await navigator.clipboard?.writeText(`نام کاربری: ${u}\nرمز عبور: ${p}`);
    setCopiedTest(true);
    addToast('مشخصات کاربر آزمایشی در حافظه کپی شد.', 'success');
    setTimeout(() => setCopiedTest(false), 2500);
  };

  const handleEnterDashboardAfterBootstrap = async () => {
    if (!bootstrapDone) return;
    await completeAuthSession(bootstrapDone.user, bootstrapDone.token);
    addToast(`خوش آمدید، ${bootstrapDone.user.displayName}`, 'success');
  };

  const formatCountdown = (totalSec: number): string => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return toPersianDigits(
      `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    );
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-gradient-to-br from-[#06122E] via-[#0B1F4B] to-[#0F2A66] text-slate-900 dark:text-slate-100 relative overflow-hidden">
      {/* Subtle architectural background accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -right-40 w-[440px] h-[440px] rounded-full bg-[#1E5BFF]/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-44 -left-44 w-[420px] h-[420px] rounded-full bg-sky-400/10 blur-3xl"
      />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-md"
      >
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-white/15 dark:border-slate-800 shadow-2xl overflow-hidden">
          {/* Brand Header */}
          <div className="bg-gradient-to-l from-[#0B1F4B] to-[#133275] text-white px-6 py-6 border-b border-white/10">
            <div className="flex items-center gap-3.5">
              {settings.customLogoDataUrl?.trim() ? (
                <img
                  src={settings.customLogoDataUrl.trim()}
                  alt={settings.companyName}
                  className="w-12 h-12 rounded-2xl bg-white p-1 object-contain shrink-0 shadow-md"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-[#1E5BFF] text-white font-extrabold text-sm tracking-tight flex items-center justify-center shrink-0 shadow-lg shadow-blue-950/50">
                  RCG
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold truncate">
                  {settings.companyName || 'مدیریت ماشین‌آلات صنعتی RCG'}
                </h1>
                <p className="text-xs text-blue-200/90 mt-0.5 truncate">
                  {bootstrapDone
                    ? 'راه‌اندازی اولیه سامانه تکمیل شد'
                    : bootstrapRequired
                    ? 'ایجاد حساب مدیر اولیه سامانه'
                    : 'ورود به پنل مدیریت و کاتالوگ دستگاه‌ها'}
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-7">
            {bootstrapDone ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 p-4 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                    <div className="font-extrabold">حساب مدیر با موفقیت ساخته شد</div>
                    <p className="opacity-90 leading-relaxed">
                      نام کاربری مدیر:{' '}
                      <strong dir="ltr" className="font-mono-num">
                        {bootstrapDone.user.username}
                      </strong>
                    </p>
                  </div>
                </div>

                {bootstrapDone.testUserCredentials && (
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        کاربر آزمایشی با دسترسی محدود (مشاهده‌گر)
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyTestCredentials}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {copiedTest ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedTest ? 'کپی شد' : 'کپی مشخصات'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      این رمز عبور فقط یک‌بار نمایش داده می‌شود. می‌توانید از آن برای تست مشاهده‌پذیری بخش‌های مجاز استفاده کنید و در بخش «مدیریت کاربران» ویرایش یا حذفش نمایید.
                    </p>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5">
                        <div className="text-[11px] text-slate-500">نام کاربری</div>
                        <div
                          dir="ltr"
                          className="font-mono-num font-bold text-slate-900 dark:text-white text-left mt-0.5 select-all"
                        >
                          {bootstrapDone.testUserCredentials.username}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5">
                        <div className="text-[11px] text-slate-500">رمز عبور</div>
                        <div
                          dir="ltr"
                          className="font-mono-num font-bold text-[var(--rcg-accent)] text-left mt-0.5 select-all"
                        >
                          {bootstrapDone.testUserCredentials.password}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleEnterDashboardAfterBootstrap}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-sm font-bold shadow-md transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>ورود به داشبورد مدیریت</span>
                </button>
              </div>
            ) : bootstrapRequired ? (
              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 p-3 text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                  برای شروع کار، حساب کاربری مدیر سیستم را با نام کاربری و رمز عبور دلخواه ایجاد کنید. پس از ورود می‌توانید در بخش «مدیریت کاربران» برای سایر همکاران حساب کاربری بسازید.
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      نام کاربری مدیر
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      نام نمایشی
                    </label>
                    <input
                      type="text"
                      value={adminDisplayName}
                      onChange={(e) => setAdminDisplayName(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      رمز عبور مدیر (حداقل ۶ کاراکتر)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const rnd = generateClientRandomPassword(12);
                        setAdminPassword(rnd);
                        setAdminPasswordConfirm(rnd);
                        setShowPassword(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--rcg-accent)] hover:underline"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>تولید رمز تصادفی</span>
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      minLength={6}
                      required
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-9 pl-10 py-2.5 text-sm text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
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

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    تکرار رمز عبور مدیر
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={adminPasswordConfirm}
                    onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                    minLength={6}
                    required
                    autoComplete="new-password"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
                  />
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createTestUser}
                    onChange={(e) => setCreateTestUser(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[var(--rcg-accent)] focus:ring-[var(--rcg-accent)]"
                  />
                  <span>
                    ساخت خودکار یک کاربر آزمایشی محدود (مشاهده‌گر) با رمز تصادفی برای بررسی سطح دسترسی‌ها
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-sm font-bold shadow-md disabled:opacity-60 transition-colors"
                >
                  {submitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'در حال راه‌اندازی...' : 'ایجاد حساب مدیر و ورود'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3.5 py-3 flex items-start gap-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div>{error}</div>
                      {lockoutSeconds > 0 && (
                        <div className="font-mono-num text-[11px] opacity-90">
                          زمان باقی‌مانده تا رفع قفل: {formatCountdown(lockoutSeconds)}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    نام کاربری
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-username"
                      type="text"
                      dir="ltr"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      autoFocus
                      required
                      disabled={lockoutSeconds > 0}
                      placeholder="username"
                      className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-10 pl-3.5 py-2.5 text-sm text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)] disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    رمز عبور
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                      disabled={lockoutSeconds > 0}
                      placeholder="••••••••"
                      className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pr-10 pl-11 py-2.5 text-sm text-left font-mono-num focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)] disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label={showPassword ? 'مخفی کردن رمز عبور' : 'نمایش رمز عبور'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || lockoutSeconds > 0}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-sm font-bold shadow-md disabled:opacity-60 transition-colors"
                >
                  {submitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'در حال بررسی...' : 'ورود به سامانه'}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] text-blue-200/70">
          دسترسی به اطلاعات بر اساس نام کاربری و سطح دسترسی تعیین‌شده توسط مدیر سیستم اعمال می‌شود.
        </p>
      </motion.div>
    </div>
  );
};
