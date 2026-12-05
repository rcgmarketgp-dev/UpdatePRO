import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { auth } from './firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/userinfo.email',
];

function createGoogleProvider(includeWorkspaceScopes = true): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  if (includeWorkspaceScopes) {
    SCOPES.forEach((scope) => p.addScope(scope));
  } else {
    p.addScope('https://www.googleapis.com/auth/userinfo.profile');
    p.addScope('https://www.googleapis.com/auth/userinfo.email');
  }
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let activeSignInPromise: Promise<GoogleSignInResult> | null = null;
let cachedAccessToken: string | null = null;
let tokenIssuedAt = 0;
const TOKEN_TTL_MS = 50 * 60 * 1000; // Refresh proactively after 50 minutes

export interface GoogleSignInResult {
  user: User;
  accessToken: string | null;
  workspaceTokenMissingReason?: string;
}

function mapFirebaseAuthError(err: { code?: string; message?: string }): string {
  switch (err.code) {
    case 'auth/popup-closed-by-user':
      return 'پنجره ورود گوگل قبل از تکمیل بسته شد.';
    case 'auth/cancelled-popup-request':
      return 'درخواست قبلی ورود لغو شد. لطفاً دوباره روی دکمه ورود کلیک کنید.';
    case 'auth/popup-blocked':
      return 'مرورگر پنجره ورود (Popup) را مسدود کرده است. لطفاً اجازه باز شدن پنجره را بدهید.';
    case 'auth/unauthorized-domain':
      return 'دامنه فعلی در تنظیمات Firebase Auth مجاز نیست (Unauthorized Domain). لطفاً دامنه را در کنسول Firebase اضافه کنید.';
    case 'auth/network-request-failed':
      return 'خطا در اتصال شبکه به سرورهای گوگل و فایربیس. اتصال اینترنت یا فیلترشکن خود را بررسی کنید.';
    case 'auth/operation-not-allowed':
      return 'ورود با گوگل در تنظیمات Firebase Authentication فعال نشده است.';
    case 'auth/user-disabled':
      return 'این حساب کاربری غیرفعال شده است.';
    case 'auth/internal-error':
      return 'خطای داخلی سرویس احراز هویت گوگل. لطفاً صفحه را رفرش کرده و مجدداً تلاش کنید.';
    default:
      return err.message || 'خطا در اتصال به حساب کاربری گوگل';
  }
}

export function initAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
  onFirebaseSession?: (user: User, hasWorkspaceToken: boolean) => void,
  onSignedOut?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken && Date.now() - tokenIssuedAt < TOKEN_TTL_MS) {
        onFirebaseSession?.(user, true);
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onFirebaseSession?.(user, false);
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onSignedOut?.();
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(
  options: { includeWorkspaceScopes?: boolean } = {}
): Promise<GoogleSignInResult> {
  if (activeSignInPromise) {
    return activeSignInPromise;
  }

  const includeWorkspaceScopes = options.includeWorkspaceScopes !== false;

  activeSignInPromise = (async () => {
    try {
      isSigningIn = true;
      const result = await signInWithPopup(auth, createGoogleProvider(includeWorkspaceScopes));
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;

      if (token) {
        cachedAccessToken = token;
        tokenIssuedAt = Date.now();
        return { user: result.user, accessToken: token };
      }

      cachedAccessToken = null;
      tokenIssuedAt = 0;
      return {
        user: result.user,
        accessToken: null,
        workspaceTokenMissingReason:
          'حساب کاربری با موفقیت متصل شد، اما توکن دسترسی گوگل درایو/شیت دریافت نشد.',
      };
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      throw new Error(mapFirebaseAuthError(err));
    } finally {
      isSigningIn = false;
      activeSignInPromise = null;
    }
  })();

  return activeSignInPromise;
}

export function getAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() - tokenIssuedAt >= TOKEN_TTL_MS) {
    return null;
  }
  return cachedAccessToken;
}

export function invalidateAccessToken(): void {
  cachedAccessToken = null;
  tokenIssuedAt = 0;
}

export function getCurrentFirebaseUser(): User | null {
  return auth.currentUser;
}

export async function googleLogout(): Promise<void> {
  await signOut(auth);
  cachedAccessToken = null;
  tokenIssuedAt = 0;
}

/**
 * Helper for Google REST API requests with automatic 401/429 handling
 */
export async function googleApiFetch(
  url: string,
  token: string,
  options: RequestInit = {},
  attempt = 0
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    invalidateAccessToken();
    throw new Error('AUTH_EXPIRED');
  }

  // Handle Google API rate limits with exponential backoff
  if ((response.status === 429 || response.status === 503) && attempt < 3) {
    const delayMs = Math.pow(2, attempt) * 900;
    await new Promise((r) => setTimeout(r, delayMs));
    return googleApiFetch(url, token, options, attempt + 1);
  }

  return response;
}
