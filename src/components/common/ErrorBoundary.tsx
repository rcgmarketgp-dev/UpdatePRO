import React from 'react';
import { formatFriendlyFirestoreError } from '../../services/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  upgradeUrl?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const friendly = formatFriendlyFirestoreError(error);
    return {
      hasError: true,
      message: friendly.message || (error instanceof Error ? error.message : 'خطای غیرمنتظره'),
      upgradeUrl: friendly.upgradeUrl,
    };
  }

  componentDidCatch(error: unknown) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4 text-center">
            <h1 className="text-base font-extrabold text-slate-900 dark:text-white">
              خطا در ارتباط یا اجرای سامانه
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            {this.state.upgradeUrl && (
              <a
                href={this.state.upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block rounded-xl bg-amber-500 text-white px-4 py-2 text-xs font-semibold"
              >
                بررسی وضعیت سهمیه Firestore
              </a>
            )}
            <div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-xl bg-[#1E6BFF] text-white px-5 py-2 text-xs font-semibold"
              >
                بارگذاری مجدد صفحه
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
