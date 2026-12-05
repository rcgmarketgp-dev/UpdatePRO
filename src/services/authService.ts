import { AdminUserRecord, AuthUser } from '../types';
import { PermissionMatrix, RolePresetKey } from '../utils/permissions';

// Held strictly in JS memory — never stored in localStorage or sessionStorage
let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryToken = token || null;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401) {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isAuthEndpoint =
      urlStr.includes('/api/auth/login') ||
      urlStr.includes('/api/auth/bootstrap-admin') ||
      urlStr.includes('/api/auth/session');
    if (!isAuthEndpoint) {
      inMemoryToken = null;
      unauthorizedHandler?.();
    }
  }

  return res;
}

export async function parseApiJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    retryAfterSeconds?: number;
    code?: string;
  };
  if (!res.ok) {
    const err = new Error(data.error || `خطای سرور (${res.status})`) as Error & {
      status?: number;
      code?: string;
      retryAfterSeconds?: number;
    };
    err.status = res.status;
    err.code = data.code;
    err.retryAfterSeconds = data.retryAfterSeconds;
    throw err;
  }
  return data;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  bootstrapRequired: boolean;
  user: AuthUser | null;
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  const res = await authFetch('/api/auth/session');
  return parseApiJson<AuthSessionResponse>(res);
}

export interface BootstrapAdminResponse {
  ok: boolean;
  user: AuthUser;
  token: string;
  testUserCredentials: {
    username: string;
    password: string;
    displayName: string;
  } | null;
}

export async function bootstrapInitialAdmin(payload: {
  username?: string;
  displayName?: string;
  password: string;
  createTestUser?: boolean;
}): Promise<BootstrapAdminResponse> {
  const res = await authFetch('/api/auth/bootstrap-admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<BootstrapAdminResponse>(res);
  setInMemoryAuthToken(data.token);
  return data;
}

export interface LoginResponse {
  ok: boolean;
  user: AuthUser;
  token: string;
}

export async function loginWithCredentials(
  username: string,
  password: string
): Promise<LoginResponse> {
  const res = await authFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseApiJson<LoginResponse>(res);
  setInMemoryAuthToken(data.token);
  return data;
}

export async function logoutSession(): Promise<void> {
  try {
    await authFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setInMemoryAuthToken(null);
  }
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; user: AuthUser; token: string }> {
  const res = await authFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await parseApiJson<{ ok: boolean; user: AuthUser; token: string }>(res);
  setInMemoryAuthToken(data.token);
  return data;
}

// --- Admin User Management APIs ---
export async function listAdminUsers(): Promise<AdminUserRecord[]> {
  const res = await authFetch('/api/users');
  const data = await parseApiJson<{ users: AdminUserRecord[] }>(res);
  return data.users || [];
}

export async function createAdminUser(payload: {
  displayName: string;
  username: string;
  password: string;
  isActive: boolean;
  rolePreset: RolePresetKey;
  mustChangePassword?: boolean;
  permissions: PermissionMatrix;
}): Promise<AdminUserRecord> {
  const res = await authFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ ok: boolean; user: AdminUserRecord }>(res);
  return data.user;
}

export async function createOrResetTestViewerUser(): Promise<{
  user: AdminUserRecord;
  credentials: { username: string; password: string };
}> {
  const res = await authFetch('/api/users/create-test-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  return parseApiJson<{
    user: AdminUserRecord;
    credentials: { username: string; password: string };
  }>(res);
}

export async function updateAdminUser(
  userId: string,
  patch: {
    displayName?: string;
    username?: string;
    isActive?: boolean;
    rolePreset?: RolePresetKey;
    mustChangePassword?: boolean;
    permissions?: PermissionMatrix;
  }
): Promise<AdminUserRecord> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{ ok: boolean; user: AdminUserRecord }>(res);
  return data.user;
}

export async function resetAdminUserPassword(
  userId: string,
  newPassword: string,
  mustChangePassword = false
): Promise<AdminUserRecord> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newPassword, mustChangePassword }),
  });
  const data = await parseApiJson<{ ok: boolean; user: AdminUserRecord }>(res);
  return data.user;
}

export async function deleteAdminUser(userId: string): Promise<void> {
  const res = await authFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  await parseApiJson<{ ok: boolean }>(res);
}
