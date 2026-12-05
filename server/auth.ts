import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type express from 'express';
import type { AuthUser } from '../src/types';
import {
  PermissionResourceKey,
  hasResourceAccess,
} from '../src/utils/permissions';
import {
  DbUserInternal,
  createSessionRecord,
  findUserById,
  getOrCreateJwtSecret,
  isSessionActive,
  revokeSessionByJti,
  toPublicAuthUser,
} from './db';

export const SESSION_COOKIE_NAME = 'rcg_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

// Precomputed dummy bcrypt hash for constant-time check when username does not exist
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12);

interface SessionJwtPayload {
  sub: string;
  jti: string;
  tv: number;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedRequest extends express.Request {
  authUser?: AuthUser;
  authSessionJti?: string;
}

export function verifyPasswordTimingSafe(plain: string, user: DbUserInternal | null): boolean {
  if (!user) {
    bcrypt.compareSync(plain, DUMMY_PASSWORD_HASH);
    return false;
  }
  return bcrypt.compareSync(plain, user.passwordHash);
}

export function validateUsernameFormat(raw: string): { ok: boolean; error?: string } {
  const cleaned = raw.trim();
  if (cleaned.length < 3 || cleaned.length > 40) {
    return { ok: false, error: 'نام کاربری باید بین ۳ تا ۴۰ کاراکتر باشد.' };
  }
  if (!/^[A-Za-z0-9._-]+$/.test(cleaned)) {
    return {
      ok: false,
      error: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، اعداد و علائم نقطه، خط تیره یا زیرخط باشد.',
    };
  }
  return { ok: true };
}

export function validatePasswordStrength(raw: string): { ok: boolean; error?: string } {
  if (typeof raw !== 'string' || raw.length < 6 || raw.length > 128) {
    return { ok: false, error: 'رمز عبور باید حداقل ۶ و حداکثر ۱۲۸ کاراکتر باشد.' };
  }
  return { ok: true };
}

export function generateRandomPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const pick = (pool: string) => pool[crypto.randomInt(0, pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function isSecureRequest(req: express.Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return Boolean(req.secure || forwardedProto.includes('https'));
}

export function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function issueSessionForUser(
  req: express.Request,
  res: express.Response,
  user: DbUserInternal
): string {
  const secret = getOrCreateJwtSecret();
  const jti = crypto.randomBytes(16).toString('hex');
  const expiresAtMs = Date.now() + SESSION_TTL_SECONDS * 1000;

  createSessionRecord({
    jti,
    userId: user.id,
    tokenVersion: user.tokenVersion,
    expiresAtMs,
  });

  const token = jwt.sign(
    {
      sub: user.id,
      jti,
      tv: user.tokenVersion,
    } satisfies SessionJwtPayload,
    secret,
    { expiresIn: SESSION_TTL_SECONDS }
  );

  setSessionCookie(req, res, token);
  return token;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function extractTokenFromRequest(req: express.Request): {
  token: string | null;
  viaCookie: boolean;
} {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function verifyCsrfForCookieMutation(req: express.Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;

  // Custom header check (cannot be sent cross-origin without explicit CORS approval)
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return true;
  }

  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;

  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }

  return false;
}

export function resolveAuthenticatedUser(req: express.Request): {
  user: AuthUser | null;
  jti: string | null;
  viaCookie: boolean;
} {
  const { token, viaCookie } = extractTokenFromRequest(req);
  if (!token) return { user: null, jti: null, viaCookie };

  try {
    const secret = getOrCreateJwtSecret();
    const decoded = jwt.verify(token, secret) as SessionJwtPayload;
    if (!decoded?.sub || !decoded?.jti || typeof decoded.tv !== 'number') {
      return { user: null, jti: null, viaCookie };
    }
    const dbUser = findUserById(decoded.sub);
    if (!dbUser || !dbUser.isActive) {
      return { user: null, jti: null, viaCookie };
    }
    if (dbUser.tokenVersion !== decoded.tv) {
      return { user: null, jti: null, viaCookie };
    }
    if (!isSessionActive(decoded.jti, dbUser.id, dbUser.tokenVersion)) {
      return { user: null, jti: null, viaCookie };
    }
    return {
      user: toPublicAuthUser(dbUser),
      jti: decoded.jti,
      viaCookie,
    };
  } catch {
    return { user: null, jti: null, viaCookie };
  }
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  const resolved = resolveAuthenticatedUser(req);
  if (!resolved.user || !resolved.jti) {
    res.status(401).json({
      error: 'نشست کاربری معتبر نیست یا منقضی شده است. لطفاً دوباره وارد شوید.',
      code: 'UNAUTHORIZED',
    });
    return;
  }

  if (resolved.viaCookie && !verifyCsrfForCookieMutation(req)) {
    res.status(403).json({
      error: 'درخواست نامعتبر است (بررسی امنیتی Origin انجام نشد).',
      code: 'CSRF_REJECTED',
    });
    return;
  }

  req.authUser = resolved.user;
  req.authSessionJti = resolved.jti;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): void {
  requireAuth(req, res, () => {
    if (!req.authUser?.isAdmin) {
      res.status(403).json({
        error: 'این بخش فقط برای مدیر سیستم قابل دسترسی است.',
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  });
}

export function requirePermission(
  resource: PermissionResourceKey,
  requiredLevel: 'view' | 'edit' = 'view'
) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    requireAuth(req, res, () => {
      if (!hasResourceAccess(req.authUser, resource, requiredLevel)) {
        res.status(403).json({
          error: 'شما مجوز انجام این عملیات یا مشاهده این بخش را ندارید.',
          code: 'FORBIDDEN',
        });
        return;
      }
      next();
    });
  };
}

export function requireAnyPermission(
  checks: Array<{ resource: PermissionResourceKey; level?: 'view' | 'edit' }>
) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction): void => {
    requireAuth(req, res, () => {
      const ok = checks.some((c) =>
        hasResourceAccess(req.authUser, c.resource, c.level ?? 'view')
      );
      if (!ok) {
        res.status(403).json({
          error: 'شما مجوز دسترسی به این عملیات را ندارید.',
          code: 'FORBIDDEN',
        });
        return;
      }
      next();
    });
  };
}

export function revokeCurrentSession(req: AuthenticatedRequest, res: express.Response): void {
  if (req.authSessionJti) {
    revokeSessionByJti(req.authSessionJti);
  } else {
    const resolved = resolveAuthenticatedUser(req);
    if (resolved.jti) revokeSessionByJti(resolved.jti);
  }
  clearSessionCookie(req, res);
}

export function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}
