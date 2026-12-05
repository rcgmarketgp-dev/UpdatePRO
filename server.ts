import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type {
  ActivityLogEntry,
  AppSettings,
  BaleIncomingMessage,
  BaleSendHistoryEntry,
  BaleSubscriber,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MaintenanceReminder,
  StatusDefinition,
} from './src/types';
import {
  DEFAULT_FIELDS,
  DEFAULT_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_STATUSES,
} from './src/utils/defaults';
import {
  ROLE_PRESETS,
  RolePresetKey,
  hasResourceAccess,
  sanitizePermissions,
} from './src/utils/permissions';
import {
  clearFailedLoginAttempts,
  createUserAccount,
  deleteBaleMessageDb,
  deleteBaleSendHistoryDb,
  deleteBaleSubscriberDb,
  deleteCustomerRecord,
  deleteMachineRecord,
  deleteReminderRecord,
  deleteUserAccount,
  findMachineById,
  findMachineByShareOrQr,
  findUserById,
  findUserByUsername,
  getDb,
  getLoginLockoutRemainingSeconds,
  getPublicSettingsProjection,
  getWorkspaceMetaValue,
  hasAnyAdmin,
  insertActivityLogDb,
  listActivityLogsDb,
  listAllUsers,
  listBaleMessagesDb,
  listBaleSendHistoryDb,
  listBaleSubscribersDb,
  listCustomers,
  listMachines,
  listReminders,
  loadPersistedBaleConfig,
  recordFailedLoginAttempt,
  recordUserLoginTimestamp,
  replaceFullWorkspaceSnapshot,
  resetUserPasswordAccount,
  savePersistedBaleConfig,
  setWorkspaceMetaValue,
  toAdminUserRecord,
  toPublicAuthUser,
  updateUserAccount,
  upsertBaleMessageDb,
  upsertBaleSendHistoryDb,
  upsertBaleSubscriberDb,
  upsertCustomerRecord,
  upsertMachineRecord,
  upsertReminderRecord,
} from './server/db';
import {
  AuthenticatedRequest,
  generateRandomPassword,
  getClientIp,
  issueSessionForUser,
  requireAdmin,
  requireAnyPermission,
  requireAuth,
  requirePermission,
  resolveAuthenticatedUser,
  revokeCurrentSession,
  validatePasswordStrength,
  validateUsernameFormat,
  verifyPasswordTimingSafe,
} from './server/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface EmptyFieldSpecInput {
  key: string;
  label: string;
  type: string;
  unit?: string;
  options?: string[];
}

interface GroundingSource {
  title: string;
  uri: string;
}

interface InlineImageInput {
  mimeType: string;
  data: string;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_CHARS = 2_800_000; // ~2MB binary per image
const FREE_SEARCH_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;

function sanitizeImages(rawImages: unknown, maxCount = 3): InlineImageInput[] {
  if (!Array.isArray(rawImages)) return [];
  const valid: InlineImageInput[] = [];
  for (const item of rawImages) {
    if (valid.length >= maxCount) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as { mimeType?: unknown; data?: unknown };
    const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
    const rawData = typeof obj.data === 'string' ? obj.data.trim() : '';
    const data = rawData.replace(/^data:[^;]+;base64,/, '');
    if (
      ALLOWED_IMAGE_MIMES.has(mimeType) &&
      data.length > 32 &&
      data.length <= MAX_IMAGE_BASE64_CHARS &&
      /^[A-Za-z0-9+/=]+$/.test(data)
    ) {
      valid.push({ mimeType, data });
    }
  }
  return valid;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeSafeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getResponseText(response: {
  text?: string;
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}): string {
  if (typeof response.text === 'string' && response.text.trim()) {
    return response.text;
  }
  const parts = response.candidates?.[0]?.content?.parts || [];
  return parts
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
}

function extractJsonObject(text: string): Record<string, unknown> {
  const cleaned = text
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const normalized = candidate.replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(normalized);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next strategy
    }
    return null;
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const sliced = tryParse(cleaned.slice(start, end + 1));
    if (sliced) return sliced;
  }
  throw new Error('INVALID_JSON_RESPONSE');
}

function isFatalAuthOrKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg === 'GEMINI_API_KEY_MISSING' ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid') ||
    msg.includes('PERMISSION_DENIED')
  );
}

async function generateJsonWithCascade(options: {
  ai: GoogleGenAI;
  contents: unknown;
  systemInstruction: string;
  preferSearch: boolean;
  fastLowThinking?: boolean;
}) {
  const attempts: Array<{ model: string; useSearch: boolean }> = options.preferSearch
    ? [
        { model: FREE_SEARCH_MODELS[0], useSearch: true },
        { model: FREE_SEARCH_MODELS[1], useSearch: true },
        { model: FREE_SEARCH_MODELS[0], useSearch: false },
        { model: FREE_SEARCH_MODELS[1], useSearch: false },
      ]
    : [
        { model: FREE_SEARCH_MODELS[0], useSearch: false },
        { model: FREE_SEARCH_MODELS[1], useSearch: false },
        { model: FREE_SEARCH_MODELS[0], useSearch: false },
      ];

  let lastErr: unknown = null;

  for (let idx = 0; idx < attempts.length; idx++) {
    const attempt = attempts[idx];
    const maxTransientRetries = 2;

    for (let retry = 0; retry <= maxTransientRetries; retry++) {
      try {
        const useLowThinking =
          options.fastLowThinking && attempt.model === FREE_SEARCH_MODELS[0];

        const baseConfig = attempt.useSearch
          ? {
              systemInstruction: options.systemInstruction,
              tools: [{ googleSearch: {} }],
              ...(useLowThinking
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            }
          : {
              systemInstruction: options.systemInstruction,
              responseMimeType: 'application/json',
              ...(useLowThinking
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            };

        const response = await options.ai.models.generateContent({
          model: attempt.model,
          contents: options.contents as never,
          config: baseConfig,
        });

        const rawText = getResponseText(response);
        if (!rawText) {
          throw new Error('EMPTY_MODEL_RESPONSE');
        }
        const parsed = extractJsonObject(rawText);
        return {
          response,
          parsed,
          modelUsed: attempt.model,
          usedSearch: attempt.useSearch,
        };
      } catch (err) {
        lastErr = err;
        const errMsg = err instanceof Error ? err.message : String(err);
        console.warn(
          `Gemini attempt failed (model=${attempt.model}, search=${attempt.useSearch}, retry=${retry}):`,
          errMsg.slice(0, 260)
        );
        if (isFatalAuthOrKeyError(err)) {
          throw err;
        }
        if (retry < maxTransientRetries) {
          const backoffMs = 350 * Math.pow(2, retry);
          await new Promise((resolve) => setTimeout(resolve, backoffMs));
        }
      }
    }
  }

  throw lastErr || new Error('ALL_AI_ATTEMPTS_FAILED');
}

function handleGeminiError(res: express.Response, err: unknown, fallbackMsg: string) {
  const message = err instanceof Error ? err.message : String(err);
  if (message === 'GEMINI_API_KEY_MISSING') {
    return res.status(503).json({
      error:
        'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) در تنظیمات Secrets سرور پیکربندی نشده است.',
    });
  }
  if (
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API key not valid')
  ) {
    return res.status(403).json({
      error: 'کلید API نامعتبر است یا دسترسی لازم را ندارد. لطفاً کلید را در بخش Settings > Secrets بررسی کنید.',
    });
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return res.status(429).json({
      error: 'سهمیه درخواست هوش مصنوعی موقتاً تکمیل شده است. چند لحظه بعد دوباره تلاش کنید.',
    });
  }
  console.error('Gemini API error:', err);
  return res.status(500).json({ error: fallbackMsg });
}

async function startServer() {
  getDb(); // Initialize SQLite schema & initial catalog seed
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '35mb' }));

  // --- Workspace Live Broadcast (SSE) ---
  const workspaceSseClients = new Map<express.Response, AuthenticatedRequest>();
  let workspaceHeartbeatTimer: ReturnType<typeof setInterval> | null = null;

  function broadcastWorkspaceChange(reason: string): void {
    const payload = JSON.stringify({ reason, at: new Date().toISOString() });
    for (const [clientRes, clientReq] of workspaceSseClients.entries()) {
      const stillValid = resolveAuthenticatedUser(clientReq);
      if (!stillValid.user) {
        try {
          clientRes.write(`event: auth_revoked\ndata: {}\n\n`);
          clientRes.end();
        } catch {
          // ignore
        }
        workspaceSseClients.delete(clientRes);
        continue;
      }
      try {
        clientRes.write(`event: workspace_changed\ndata: ${payload}\n\n`);
      } catch {
        workspaceSseClients.delete(clientRes);
      }
    }
  }

  function ensureWorkspaceHeartbeat(): void {
    if (workspaceHeartbeatTimer) return;
    workspaceHeartbeatTimer = setInterval(() => {
      for (const [clientRes, clientReq] of workspaceSseClients.entries()) {
        const stillValid = resolveAuthenticatedUser(clientReq);
        if (!stillValid.user) {
          try {
            clientRes.write(`event: auth_revoked\ndata: {}\n\n`);
            clientRes.end();
          } catch {
            // ignore
          }
          workspaceSseClients.delete(clientRes);
          continue;
        }
        try {
          clientRes.write(': ping\n\n');
        } catch {
          workspaceSseClients.delete(clientRes);
        }
      }
      if (workspaceSseClients.size === 0 && workspaceHeartbeatTimer) {
        clearInterval(workspaceHeartbeatTimer);
        workspaceHeartbeatTimer = null;
      }
    }, 20000);
  }

  // --- Authentication & Session Routes ---
  app.get('/api/auth/session', (req, res) => {
    const adminExists = hasAnyAdmin();
    const resolved = resolveAuthenticatedUser(req);
    return res.json({
      authenticated: Boolean(resolved.user),
      bootstrapRequired: !adminExists,
      user: resolved.user,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (hasAnyAdmin()) {
      return res.status(409).json({
        error: 'حساب مدیر سیستم قبلاً ایجاد شده است. لطفاً با نام کاربری و رمز عبور وارد شوید.',
      });
    }

    const body = req.body as {
      username?: unknown;
      displayName?: unknown;
      password?: unknown;
      createTestUser?: unknown;
    };

    const username = typeof body?.username === 'string' && body.username.trim()
      ? body.username.trim()
      : 'admin';
    const displayName = typeof body?.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 80)
      : 'مدیر سامانه RCG';
    const password = typeof body?.password === 'string' ? body.password : '';

    const uCheck = validateUsernameFormat(username);
    if (!uCheck.ok) return res.status(400).json({ error: uCheck.error });

    const pCheck = validatePasswordStrength(password);
    if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });

    try {
      const admin = createUserAccount({
        username,
        displayName,
        password,
        isAdmin: true,
        isActive: true,
        rolePreset: 'admin',
        mustChangePassword: false,
      });
      recordUserLoginTimestamp(admin.id);
      const token = issueSessionForUser(req, res, admin);

      let testUserCredentials: { username: string; password: string; displayName: string } | null = null;
      if (body?.createTestUser !== false) {
        try {
          const testPass = generateRandomPassword(10);
          const testUser = createUserAccount({
            username: 'test_viewer',
            displayName: 'کاربر آزمایشی (مشاهده‌گر)',
            password: testPass,
            isAdmin: false,
            isActive: true,
            rolePreset: 'viewer',
            mustChangePassword: false,
            permissions: ROLE_PRESETS.viewer.permissions,
          });
          testUserCredentials = {
            username: testUser.username,
            password: testPass,
            displayName: testUser.displayName,
          };
        } catch {
          // Ignore if test_viewer already existed
        }
      }

      return res.status(201).json({
        ok: true,
        user: toPublicAuthUser(findUserById(admin.id) || admin),
        token,
        testUserCredentials,
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'خطا در ایجاد حساب مدیر اولیه',
      });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { username?: unknown; password?: unknown };
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      return res.status(400).json({
        error: 'نام کاربری یا رمز عبور اشتباه است',
      });
    }

    const clientIp = getClientIp(req);
    const attemptKeys = [`ip:${clientIp}`, `user:${username.toLowerCase()}`];
    const lockoutSec = getLoginLockoutRemainingSeconds(attemptKeys);
    if (lockoutSec > 0) {
      return res.status(429).json({
        error: `تعداد تلاش‌های ناموفق بیش از حد مجاز بوده است. لطفاً ${Math.ceil(lockoutSec / 60)} دقیقه دیگر دوباره تلاش کنید.`,
        retryAfterSeconds: lockoutSec,
        code: 'LOCKED_OUT',
      });
    }

    const userRecord = findUserByUsername(username);
    const passwordOk = verifyPasswordTimingSafe(password, userRecord);

    if (!userRecord || !passwordOk || !userRecord.isActive) {
      const failState = recordFailedLoginAttempt(attemptKeys);
      if (failState.locked) {
        return res.status(429).json({
          error: `به دلیل چندین ورود ناموفق متوالی، ورود به مدت ${Math.ceil(failState.retryAfterSeconds / 60)} دقیقه قفل شد.`,
          retryAfterSeconds: failState.retryAfterSeconds,
          code: 'LOCKED_OUT',
        });
      }
      return res.status(401).json({
        error: 'نام کاربری یا رمز عبور اشتباه است',
      });
    }

    clearFailedLoginAttempts(attemptKeys);
    recordUserLoginTimestamp(userRecord.id);
    const freshUser = findUserById(userRecord.id) || userRecord;
    const token = issueSessionForUser(req, res, freshUser);

    return res.json({
      ok: true,
      user: toPublicAuthUser(freshUser),
      token,
    });
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    revokeCurrentSession(req, res);
    return res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const body = req.body as { currentPassword?: unknown; newPassword?: unknown };
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'رمز عبور فعلی و رمز عبور جدید الزامی هستند.' });
    }

    const pCheck = validatePasswordStrength(newPassword);
    if (!pCheck.ok) {
      return res.status(400).json({ error: pCheck.error });
    }

    const dbUser = findUserById(authUser.id);
    if (!dbUser || !bcrypt.compareSync(currentPassword, dbUser.passwordHash)) {
      return res.status(400).json({ error: 'رمز عبور فعلی صحیح نیست.' });
    }

    const updated = resetUserPasswordAccount(dbUser.id, newPassword, false);
    const freshToken = issueSessionForUser(req, res, updated);
    return res.json({
      ok: true,
      user: toPublicAuthUser(updated),
      token: freshToken,
    });
  });

  // --- Admin-Only User Management Routes ---
  app.get('/api/users', requireAdmin, (_req, res) => {
    return res.json({ users: listAllUsers() });
  });

  app.post('/api/users', requireAdmin, (req, res) => {
    const body = req.body as {
      displayName?: unknown;
      username?: unknown;
      password?: unknown;
      isActive?: unknown;
      rolePreset?: unknown;
      mustChangePassword?: unknown;
      permissions?: Record<string, unknown>;
    };

    const displayName = typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 80) : '';
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!displayName) {
      return res.status(400).json({ error: 'نام نمایشی کاربر الزامی است.' });
    }
    const uCheck = validateUsernameFormat(username);
    if (!uCheck.ok) return res.status(400).json({ error: uCheck.error });

    const pCheck = validatePasswordStrength(password);
    if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });

    const rolePresetRaw = typeof body?.rolePreset === 'string' ? body.rolePreset : 'custom';
    const rolePreset: RolePresetKey = ['viewer', 'sales', 'technician', 'operator', 'custom'].includes(
      rolePresetRaw
    )
      ? (rolePresetRaw as RolePresetKey)
      : 'custom';

    const permissions =
      rolePreset !== 'custom' && !body?.permissions
        ? ROLE_PRESETS[rolePreset].permissions
        : sanitizePermissions(body?.permissions);

    try {
      const created = createUserAccount({
        username,
        displayName,
        password,
        isAdmin: false,
        isActive: body?.isActive !== false,
        rolePreset,
        mustChangePassword: Boolean(body?.mustChangePassword),
        permissions,
      });
      return res.status(201).json({ ok: true, user: toAdminUserRecord(created) });
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_EXISTS') {
        return res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      }
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'خطا در ایجاد کاربر جدید',
      });
    }
  });

  app.post('/api/users/create-test-user', requireAdmin, (_req, res) => {
    const generatedPassword = generateRandomPassword(10);
    const targetUsername = 'test_viewer';
    const existing = findUserByUsername(targetUsername);

    if (existing && existing.isAdmin) {
      return res.status(400).json({ error: 'نام کاربری آزمایشی با حساب مدیر تداخل دارد.' });
    }

    if (existing) {
      const updated = resetUserPasswordAccount(existing.id, generatedPassword, false);
      const { user } = updateUserAccount(updated.id, {
        displayName: 'کاربر آزمایشی (مشاهده‌گر)',
        isActive: true,
        rolePreset: 'viewer',
        permissions: ROLE_PRESETS.viewer.permissions,
      });
      return res.json({
        ok: true,
        user: toAdminUserRecord(user),
        credentials: {
          username: user.username,
          password: generatedPassword,
        },
      });
    }

    const created = createUserAccount({
      username: targetUsername,
      displayName: 'کاربر آزمایشی (مشاهده‌گر)',
      password: generatedPassword,
      isAdmin: false,
      isActive: true,
      rolePreset: 'viewer',
      mustChangePassword: false,
      permissions: ROLE_PRESETS.viewer.permissions,
    });
    return res.status(201).json({
      ok: true,
      user: toAdminUserRecord(created),
      credentials: {
        username: created.username,
        password: generatedPassword,
      },
    });
  });

  app.put('/api/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const existing = findUserById(targetId);
    if (!existing) {
      return res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    }

    const body = req.body as {
      displayName?: unknown;
      username?: unknown;
      isActive?: unknown;
      rolePreset?: unknown;
      mustChangePassword?: unknown;
      permissions?: Record<string, unknown>;
    };

    if (existing.isAdmin && body?.isActive === false) {
      return res.status(400).json({ error: 'غیرفعال کردن حساب مدیر اصلی مجاز نیست.' });
    }

    if (typeof body?.username === 'string') {
      const uCheck = validateUsernameFormat(body.username);
      if (!uCheck.ok) return res.status(400).json({ error: uCheck.error });
    }

    if (typeof body?.displayName === 'string' && !body.displayName.trim()) {
      return res.status(400).json({ error: 'نام نمایشی نمی‌تواند خالی باشد.' });
    }

    const rolePresetRaw = typeof body?.rolePreset === 'string' ? body.rolePreset : undefined;
    const rolePreset: RolePresetKey | undefined =
      rolePresetRaw && ['viewer', 'sales', 'technician', 'operator', 'custom'].includes(rolePresetRaw)
        ? (rolePresetRaw as RolePresetKey)
        : undefined;

    try {
      const { user, sessionsRevoked } = updateUserAccount(targetId, {
        displayName:
          typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 80) : undefined,
        username: typeof body?.username === 'string' ? body.username.trim() : undefined,
        isActive: typeof body?.isActive === 'boolean' ? body.isActive : undefined,
        rolePreset,
        mustChangePassword:
          typeof body?.mustChangePassword === 'boolean' ? body.mustChangePassword : undefined,
        permissions: body?.permissions ? sanitizePermissions(body.permissions) : undefined,
      });

      if (sessionsRevoked) {
        broadcastWorkspaceChange('session_revoked');
      }
      return res.json({ ok: true, user: toAdminUserRecord(user) });
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_EXISTS') {
        return res.status(409).json({ error: 'این نام کاربری قبلاً توسط کاربر دیگری ثبت شده است.' });
      }
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'خطا در بروزرسانی اطلاعات کاربر',
      });
    }
  });

  app.post('/api/users/:id/reset-password', requireAdmin, (req, res) => {
    const targetId = req.params.id;
    const existing = findUserById(targetId);
    if (!existing) {
      return res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    }

    const body = req.body as { newPassword?: unknown; mustChangePassword?: unknown };
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const pCheck = validatePasswordStrength(newPassword);
    if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });

    const updated = resetUserPasswordAccount(
      targetId,
      newPassword,
      Boolean(body?.mustChangePassword)
    );
    return res.json({ ok: true, user: toAdminUserRecord(updated) });
  });

  app.delete('/api/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    if (req.authUser?.id === targetId) {
      return res.status(400).json({ error: 'حذف حساب کاربری فعال خودتان مجاز نیست.' });
    }
    const existing = findUserById(targetId);
    if (!existing) {
      return res.status(404).json({ error: 'کاربر مورد نظر یافت نشد.' });
    }
    if (existing.isAdmin) {
      return res.status(400).json({ error: 'حذف حساب مدیر سیستم مجاز نیست.' });
    }
    deleteUserAccount(targetId);
    broadcastWorkspaceChange('session_revoked');
    return res.json({ ok: true });
  });

  // --- Public Sanitized Machine View (?share= / ?qr=) ---
  app.get('/api/public/machine', (req, res) => {
    const shareToken = typeof req.query.share === 'string' ? req.query.share.trim() : '';
    const qrId = typeof req.query.qr === 'string' ? req.query.qr.trim() : '';
    if (!shareToken && !qrId) {
      return res.status(400).json({ error: 'شناسه کاتالوگ نامعتبر است.' });
    }

    const machine = findMachineByShareOrQr({
      shareToken: shareToken || undefined,
      qrId: qrId || undefined,
    });
    if (!machine || machine.isDeleted) {
      return res.status(404).json({ error: 'دستگاه مورد نظر یافت نشد.' });
    }

    if (!qrId && machine.publicShare) {
      if (!machine.publicShare.enabled) {
        return res.status(403).json({ error: 'لینک اشتراک‌گذاری غیرفعال است.' });
      }
      if (
        machine.publicShare.expiresAt &&
        new Date(machine.publicShare.expiresAt).getTime() < Date.now()
      ) {
        return res.status(410).json({ error: 'مهلت مشاهده این کاتالوگ به پایان رسیده است.' });
      }
    }

    const fields = getWorkspaceMetaValue<FieldDefinition[]>('fields', DEFAULT_FIELDS);
    const statuses = getWorkspaceMetaValue<StatusDefinition[]>('statuses', DEFAULT_STATUSES);
    const fullSettings = getWorkspaceMetaValue<AppSettings>('settings', DEFAULT_SETTINGS);

    const cfg = qrId ? undefined : machine.publicShare;
    const includePrice = cfg?.includePrice ?? true;
    const includeStatus = cfg?.includeStatus ?? true;
    const includeContact = cfg?.includeContact ?? true;
    const selectedFields =
      cfg?.selectedFields ||
      fields.filter((f) => f.visible && f.key !== 'purchasePrice').map((f) => f.key);

    const sanitizedSpecs: Record<string, string | number | boolean | string[]> = {};
    for (const [k, v] of Object.entries(machine.specs || {})) {
      if (k === 'purchasePrice') continue;
      if (k === 'salePrice' && !includePrice) continue;
      if (selectedFields.includes(k) || k === 'year' || k === 'description') {
        sanitizedSpecs[k] = v;
      }
    }

    const photos = cfg?.selectedPhotoIds?.length
      ? machine.photos.filter((p) => cfg.selectedPhotoIds.includes(p.id))
      : machine.photos;

    return res.json({
      machine: {
        id: machine.id,
        model: machine.model,
        brand: machine.brand,
        machineType: machine.machineType,
        statusId: includeStatus ? machine.statusId : '',
        specs: sanitizedSpecs,
        photos,
        coverPhotoId: machine.coverPhotoId,
        publicShare: machine.publicShare,
        notes: '',
        overhaulLogs: [],
        documents: [],
        statusHistory: [],
        createdAt: machine.createdAt,
        updatedAt: machine.updatedAt,
      },
      fields: fields.filter((f) => f.key !== 'purchasePrice'),
      statuses: includeStatus ? statuses : [],
      settings: {
        ...getPublicSettingsProjection(fullSettings, false),
        contactPhone: includeContact ? fullSettings.contactPhone : '',
        contactAddress: includeContact ? fullSettings.contactAddress : '',
      },
    });
  });

  // --- Authenticated Workspace Data & RBAC Routes ---
  app.get('/api/workspace/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    workspaceSseClients.set(res, req);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    ensureWorkspaceHeartbeat();

    req.on('close', () => {
      workspaceSseClients.delete(res);
    });
  });

  app.get('/api/workspace/bootstrap', requireAuth, (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const canSeeTrash = hasResourceAccess(authUser, 'trash', 'view');
    const canSeeMachines =
      hasResourceAccess(authUser, 'machines', 'view') ||
      hasResourceAccess(authUser, 'dashboard', 'view') ||
      hasResourceAccess(authUser, 'calendar', 'view') ||
      hasResourceAccess(authUser, 'driveGallery', 'view') ||
      hasResourceAccess(authUser, 'baleBot', 'view') ||
      hasResourceAccess(authUser, 'sendHistory', 'view') ||
      canSeeTrash;

    const canSeeCrm = hasResourceAccess(authUser, 'crm', 'view');
    const canSeeCalendar =
      hasResourceAccess(authUser, 'calendar', 'view') ||
      hasResourceAccess(authUser, 'dashboard', 'view');
    const canSeeBale = hasResourceAccess(authUser, 'baleBot', 'view') || canSeeCrm;
    const canSeeHistory =
      hasResourceAccess(authUser, 'sendHistory', 'view') ||
      hasResourceAccess(authUser, 'baleBot', 'view');
    const canSeeActivity =
      authUser.isAdmin || hasResourceAccess(authUser, 'dashboard', 'view');

    const machines = canSeeMachines ? listMachines(canSeeTrash) : [];
    const fields = getWorkspaceMetaValue<FieldDefinition[]>('fields', DEFAULT_FIELDS);
    const presets = getWorkspaceMetaValue<FieldPreset[]>('presets', DEFAULT_PRESETS);
    const statuses = getWorkspaceMetaValue<StatusDefinition[]>('statuses', DEFAULT_STATUSES);
    const fullSettings = getWorkspaceMetaValue<AppSettings>('settings', DEFAULT_SETTINGS);

    return res.json({
      machines,
      fields,
      presets,
      statuses,
      customers: canSeeCrm ? listCustomers() : [],
      reminders: canSeeCalendar ? listReminders() : [],
      baleSubscribers: canSeeBale ? listBaleSubscribersDb() : [],
      baleMessages: canSeeBale ? listBaleMessagesDb(200) : [],
      baleSendHistory: canSeeHistory ? listBaleSendHistoryDb(200) : [],
      activityLog: canSeeActivity ? listActivityLogsDb(150) : [],
      settings: getPublicSettingsProjection(fullSettings, authUser.isAdmin),
      syncedAt: new Date().toISOString(),
    });
  });

  app.post('/api/workspace/sync-snapshot', requireAdmin, (req, res) => {
    const body = req.body as {
      machines?: Machine[];
      fields?: FieldDefinition[];
      presets?: FieldPreset[];
      statuses?: StatusDefinition[];
      customers?: CustomerLead[];
      reminders?: MaintenanceReminder[];
      baleSubscribers?: BaleSubscriber[];
      baleMessages?: BaleIncomingMessage[];
      baleSendHistory?: BaleSendHistoryEntry[];
      activityLog?: ActivityLogEntry[];
      settings?: AppSettings;
    };
    replaceFullWorkspaceSnapshot(body || {});
    broadcastWorkspaceChange('snapshot_synced');
    return res.json({ ok: true, syncedAt: new Date().toISOString() });
  });

  app.post('/api/workspace/machines', requirePermission('machines', 'edit'), (req, res) => {
    const machine = req.body?.machine as Machine | undefined;
    if (!machine || !machine.id || !machine.model) {
      return res.status(400).json({ error: 'اطلاعات دستگاه کامل نیست.' });
    }
    const saved = upsertMachineRecord(machine);
    broadcastWorkspaceChange('machine_created');
    return res.status(201).json({ ok: true, machine: saved });
  });

  app.put(
    '/api/workspace/machines/:id',
    requireAnyPermission([
      { resource: 'machines', level: 'edit' },
      { resource: 'driveGallery', level: 'edit' },
      { resource: 'trash', level: 'edit' },
    ]),
    (req: AuthenticatedRequest, res) => {
      const id = req.params.id;
      const incoming = req.body?.machine as Machine | undefined;
      if (!incoming || incoming.id !== id) {
        return res.status(400).json({ error: 'اطلاعات بروزرسانی دستگاه نامعتبر است.' });
      }
      const existing = findMachineById(id);
      const authUser = req.authUser!;
      if (!authUser.isAdmin) {
        const canTrash = hasResourceAccess(authUser, 'trash', 'edit');
        const canMachines = hasResourceAccess(authUser, 'machines', 'edit');
        const trashToggleOnly = Boolean(existing?.isDeleted) !== Boolean(incoming.isDeleted);
        if (trashToggleOnly && !canTrash && !canMachines) {
          return res.status(403).json({ error: 'شما مجوز تغییر وضعیت بازیافت را ندارید.' });
        }
      }
      const saved = upsertMachineRecord(incoming);
      broadcastWorkspaceChange('machine_updated');
      return res.json({ ok: true, machine: saved });
    }
  );

  app.delete('/api/workspace/machines/:id', requirePermission('trash', 'edit'), (req, res) => {
    deleteMachineRecord(req.params.id);
    broadcastWorkspaceChange('machine_deleted');
    return res.json({ ok: true });
  });

  app.post('/api/workspace/customers', requirePermission('crm', 'edit'), (req, res) => {
    const customer = req.body?.customer as CustomerLead | undefined;
    if (!customer || !customer.id || !customer.name) {
      return res.status(400).json({ error: 'اطلاعات مشتری نامعتبر است.' });
    }
    const saved = upsertCustomerRecord(customer);
    broadcastWorkspaceChange('customer_upserted');
    return res.status(201).json({ ok: true, customer: saved });
  });

  app.put('/api/workspace/customers/:id', requirePermission('crm', 'edit'), (req, res) => {
    const customer = req.body?.customer as CustomerLead | undefined;
    if (!customer || customer.id !== req.params.id) {
      return res.status(400).json({ error: 'اطلاعات مشتری نامعتبر است.' });
    }
    const saved = upsertCustomerRecord(customer);
    broadcastWorkspaceChange('customer_upserted');
    return res.json({ ok: true, customer: saved });
  });

  app.delete('/api/workspace/customers/:id', requirePermission('crm', 'edit'), (req, res) => {
    deleteCustomerRecord(req.params.id);
    broadcastWorkspaceChange('customer_deleted');
    return res.json({ ok: true });
  });

  app.post('/api/workspace/reminders', requirePermission('calendar', 'edit'), (req, res) => {
    const reminder = req.body?.reminder as MaintenanceReminder | undefined;
    if (!reminder || !reminder.id || !reminder.title) {
      return res.status(400).json({ error: 'اطلاعات یادآور نامعتبر است.' });
    }
    const saved = upsertReminderRecord(reminder);
    broadcastWorkspaceChange('reminder_upserted');
    return res.status(201).json({ ok: true, reminder: saved });
  });

  app.put('/api/workspace/reminders/:id', requirePermission('calendar', 'edit'), (req, res) => {
    const reminder = req.body?.reminder as MaintenanceReminder | undefined;
    if (!reminder || reminder.id !== req.params.id) {
      return res.status(400).json({ error: 'اطلاعات یادآور نامعتبر است.' });
    }
    const saved = upsertReminderRecord(reminder);
    broadcastWorkspaceChange('reminder_upserted');
    return res.json({ ok: true, reminder: saved });
  });

  app.delete('/api/workspace/reminders/:id', requirePermission('calendar', 'edit'), (req, res) => {
    deleteReminderRecord(req.params.id);
    broadcastWorkspaceChange('reminder_deleted');
    return res.json({ ok: true });
  });

  app.post(
    '/api/workspace/bale-subscribers/batch',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'crm', level: 'edit' },
    ]),
    (req, res) => {
      const items = Array.isArray(req.body?.subscribers)
        ? (req.body.subscribers as BaleSubscriber[])
        : [];
      for (const item of items.slice(0, 100)) {
        if (item?.id && item?.chatId) {
          upsertBaleSubscriberDb(item);
          runtimeBaleSubscribers.set(item.chatId, item);
        }
      }
      broadcastWorkspaceChange('bale_subscribers_updated');
      return res.json({ ok: true });
    }
  );

  app.delete(
    '/api/workspace/bale-subscribers/:id',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'crm', level: 'edit' },
    ]),
    (req, res) => {
      deleteBaleSubscriberDb(req.params.id);
      for (const [chatId, sub] of runtimeBaleSubscribers.entries()) {
        if (sub.id === req.params.id) runtimeBaleSubscribers.delete(chatId);
      }
      broadcastWorkspaceChange('bale_subscribers_updated');
      return res.json({ ok: true });
    }
  );

  app.post(
    '/api/workspace/bale-messages/batch',
    requireAnyPermission([
      { resource: 'crm', level: 'edit' },
      { resource: 'baleBot', level: 'edit' },
    ]),
    (req, res) => {
      const items = Array.isArray(req.body?.messages)
        ? (req.body.messages as BaleIncomingMessage[])
        : [];
      for (const msg of items.slice(0, 100)) {
        if (msg?.id) {
          upsertBaleMessageDb(msg);
          runtimeBaleIncomingMessages.set(msg.id, msg);
        }
      }
      broadcastWorkspaceChange('bale_messages_updated');
      return res.json({ ok: true });
    }
  );

  app.delete(
    '/api/workspace/bale-messages/:id',
    requireAnyPermission([
      { resource: 'crm', level: 'edit' },
      { resource: 'baleBot', level: 'edit' },
    ]),
    (req, res) => {
      deleteBaleMessageDb(req.params.id);
      runtimeBaleIncomingMessages.delete(req.params.id);
      broadcastWorkspaceChange('bale_messages_updated');
      return res.json({ ok: true });
    }
  );

  app.post(
    '/api/workspace/bale-history',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'sendHistory', level: 'edit' },
      { resource: 'machines', level: 'edit' },
    ]),
    (req, res) => {
      const entry = req.body?.entry as BaleSendHistoryEntry | undefined;
      if (!entry || !entry.id) {
        return res.status(400).json({ error: 'اطلاعات تاریخچه ارسال نامعتبر است.' });
      }
      const saved = upsertBaleSendHistoryDb(entry);
      broadcastWorkspaceChange('bale_history_updated');
      return res.status(201).json({ ok: true, entry: saved });
    }
  );

  app.put(
    '/api/workspace/bale-history/:id',
    requirePermission('sendHistory', 'edit'),
    (req, res) => {
      const entry = req.body?.entry as BaleSendHistoryEntry | undefined;
      if (!entry || entry.id !== req.params.id) {
        return res.status(400).json({ error: 'اطلاعات تاریخچه ارسال نامعتبر است.' });
      }
      const saved = upsertBaleSendHistoryDb(entry);
      broadcastWorkspaceChange('bale_history_updated');
      return res.json({ ok: true, entry: saved });
    }
  );

  app.delete(
    '/api/workspace/bale-history/:id',
    requirePermission('sendHistory', 'edit'),
    (req, res) => {
      deleteBaleSendHistoryDb(req.params.id);
      broadcastWorkspaceChange('bale_history_updated');
      return res.json({ ok: true });
    }
  );

  app.put('/api/workspace/schema', requirePermission('fields', 'edit'), (req, res) => {
    const body = req.body as {
      fields?: FieldDefinition[];
      presets?: FieldPreset[];
      statuses?: StatusDefinition[];
    };
    if (Array.isArray(body?.fields)) setWorkspaceMetaValue('fields', body.fields);
    if (Array.isArray(body?.presets)) setWorkspaceMetaValue('presets', body.presets);
    if (Array.isArray(body?.statuses)) setWorkspaceMetaValue('statuses', body.statuses);
    broadcastWorkspaceChange('schema_updated');
    return res.json({ ok: true });
  });

  app.put('/api/workspace/settings', requireAdmin, (req, res) => {
    const nextSettings = req.body?.settings as AppSettings | undefined;
    if (!nextSettings || typeof nextSettings !== 'object') {
      return res.status(400).json({ error: 'تنظیمات نامعتبر است.' });
    }
    setWorkspaceMetaValue('settings', nextSettings);
    broadcastWorkspaceChange('settings_updated');
    return res.json({ ok: true, settings: nextSettings });
  });

  app.post('/api/workspace/activity', requireAuth, (req: AuthenticatedRequest, res) => {
    const entry = req.body?.entry as ActivityLogEntry | undefined;
    if (!entry || !entry.id || !entry.action) {
      return res.status(400).json({ error: 'گزارش فعالیت نامعتبر است.' });
    }
    const cleanEntry: ActivityLogEntry = {
      ...entry,
      user: req.authUser!.displayName,
    };
    insertActivityLogDb(cleanEntry);
    return res.status(201).json({ ok: true, entry: cleanEntry });
  });

  app.get('/api/ai/status', requireAuth, (_req, res) => {
    const connected = Boolean((process.env.GEMINI_API_KEY || '').trim());
    return res.json({
      connected,
      primaryModel: FREE_SEARCH_MODELS[0],
      fallbackModels: FREE_SEARCH_MODELS.slice(1),
      alwaysOn: true,
    });
  });

  app.post('/api/lookup-machine-specs', requirePermission('machines', 'edit'), async (req, res) => {
    try {
      const body = req.body as {
        model?: unknown;
        brand?: unknown;
        machineType?: unknown;
        year?: unknown;
        emptyFields?: unknown;
        images?: unknown;
      };

      const model = typeof body?.model === 'string' ? body.model.trim().slice(0, 200) : '';
      const brand = typeof body?.brand === 'string' ? body.brand.trim().slice(0, 120) : '';
      const machineType =
        typeof body?.machineType === 'string' ? body.machineType.trim().slice(0, 120) : '';
      const year =
        typeof body?.year === 'string' || typeof body?.year === 'number'
          ? String(body.year).trim().slice(0, 20)
          : '';
      const images = sanitizeImages(body?.images, 3);

      if (!model && !brand && images.length === 0) {
        return res.status(400).json({
          error: 'لطفاً حداقل نام مدل/برند دستگاه را وارد کنید یا حداقل یک تصویر از دستگاه آپلود نمایید.',
        });
      }

      const rawFields = Array.isArray(body?.emptyFields) ? body.emptyFields : [];
      const emptyFields: EmptyFieldSpecInput[] = rawFields
        .slice(0, 40)
        .filter(
          (f): f is EmptyFieldSpecInput =>
            Boolean(f) &&
            typeof f === 'object' &&
            typeof (f as EmptyFieldSpecInput).key === 'string' &&
            typeof (f as EmptyFieldSpecInput).label === 'string'
        )
        .map((f) => ({
          key: f.key.trim().slice(0, 80),
          label: f.label.trim().slice(0, 120),
          type: typeof f.type === 'string' ? f.type.trim().slice(0, 30) : 'text',
          unit: typeof f.unit === 'string' ? f.unit.trim().slice(0, 30) : undefined,
          options: Array.isArray(f.options)
            ? f.options.filter((o): o is string => typeof o === 'string').slice(0, 30)
            : undefined,
        }));

      if (emptyFields.length === 0) {
        return res.status(400).json({
          error: 'هیچ فیلد خالی برای تکمیل وجود ندارد.',
        });
      }

      const ai = getGeminiClient();

      const fieldDescriptions = emptyFields
        .map((f) => {
          const parts = [`- key: "${f.key}" | عنوان فارسی: "${f.label}" | نوع: ${f.type}`];
          if (f.unit) parts.push(`واحد: ${f.unit}`);
          if (f.options && f.options.length > 0) {
            parts.push(`گزینه‌های مجاز: [${f.options.join('، ')}]`);
          }
          return parts.join(' | ');
        })
        .join('\n');

      const systemInstruction = `شما کارشناس ارشد فنی ماشین‌آلات صنعتی چوب و MDF (CNC روتر، اره دورکن، لبه‌چسبان، سوراخ‌کار چندمحور و پرس وکیوم) هستید.
وظیفه شما تحلیل دقیق تصاویر ارسالی دستگاه (در صورت وجود: پلاک مشخصات فنی، لوگو، کنترلر، اسپیندل، میز کار، ایستگاه‌ها و بدنه) و جستجو در اینترنت با ابزار Google Search برای استخراج مشخصات فنی قطعی و صحیح از کاتالوگ سازنده و منابع معتبر این حوزه است.

قوانین بسیار مهم:
1. فقط برای کلیدهایی (key) که در فهرست «فیلدهای خالی» داده شده مقدار برگردانید.
2. مقادیر باید کاملاً **مختصر، دقیق و قطعی** باشند (مثال: "2100 × 3100 × 250 mm" یا "9 kW HSD" یا "آلمان"). از نوشتن جملات تبلیغاتی یا توضیحات طولانی خودداری کنید (فقط برای کلید description می‌توانید ۱ تا ۲ جمله فنی کوتاه بنویسید).
3. اگر برای یک فیلد اطلاعات قطعی و مطمئن از تصویر یا منابع معتبر پیدا نکردید، مقدار آن کلید را null بگذارید یا حذف کنید؛ هرگز حدس نزنید.
4. برای فیلدهای عددی (number) فقط عدد خالص بدون واحد بنویسید (مثال: 2850). برای فیلدهای dropdown در صورت امکان دقیقاً یکی از گزینه‌های مجاز را انتخاب کنید.
5. خروجی را منحصراً به صورت یک JSON معتبر بدون هیچ متن اضافه با ساختار زیر برگردانید:
{
  "specs": { "<key>": <value_or_null> },
  "note": "توضیح کوتاه فارسی درباره تشخیص از تصویر و/یا منابع اینترنتی بررسی‌شده"
}`;

      const userPrompt = `اطلاعات ثبت‌شده فعلی دستگاه:
- مدل: ${model || 'نامشخص (در صورت امکان از روی تصویر/پلاک تشخیص دهید)'}
- برند: ${brand || 'نامشخص (در صورت امکان از روی تصویر/لوگو تشخیص دهید)'}
- نوع دستگاه: ${machineType || 'نامشخص'}
- سال ساخت: ${year || 'نامشخص'}
- تعداد تصاویر پیوست برای تحلیل: ${images.length}

فیلدهای خالی پروفایل که باید فقط با داده‌های قطعی و مطمئن تکمیل شوند:
${fieldDescriptions}`;

      const contents =
        images.length > 0
          ? [
              ...images.map((img) => ({
                inlineData: { mimeType: img.mimeType, data: img.data },
              })),
              { text: userPrompt },
            ]
          : userPrompt;

      const { response, parsed, modelUsed, usedSearch } = await generateJsonWithCascade({
        ai,
        contents,
        systemInstruction,
        preferSearch: true,
      });

      const rawSpecs =
        parsed.specs && typeof parsed.specs === 'object' && !Array.isArray(parsed.specs)
          ? (parsed.specs as Record<string, unknown>)
          : parsed;

      const allowedKeys = new Map(emptyFields.map((f) => [f.key, f]));
      const filteredSpecs: Record<string, string | number | boolean | string[]> = {};

      for (const [k, v] of Object.entries(rawSpecs)) {
        const fieldDef = allowedKeys.get(k);
        if (!fieldDef || v === null || v === undefined) continue;

        if (fieldDef.type === 'number' || fieldDef.type === 'price') {
          const num = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''));
          if (Number.isFinite(num) && num > 0) {
            filteredSpecs[k] = num;
          }
        } else if (fieldDef.type === 'yes-no' || fieldDef.type === 'boolean') {
          if (typeof v === 'boolean') {
            filteredSpecs[k] = v;
          } else if (String(v).trim() === 'بله' || String(v).trim().toLowerCase() === 'true') {
            filteredSpecs[k] = true;
          } else if (String(v).trim() === 'خیر' || String(v).trim().toLowerCase() === 'false') {
            filteredSpecs[k] = false;
          }
        } else if (fieldDef.type === 'multi-select') {
          if (Array.isArray(v)) {
            const arr = v.map((x) => String(x).trim()).filter(Boolean);
            if (arr.length > 0) filteredSpecs[k] = arr;
          } else {
            const str = String(v).trim();
            if (str) filteredSpecs[k] = [str];
          }
        } else {
          const str = String(v).trim();
          if (str && str.toLowerCase() !== 'null' && str !== 'نامشخص' && str !== '—') {
            filteredSpecs[k] = str;
          }
        }
      }

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const seenUris = new Set<string>();
      const sources: GroundingSource[] = [];

      for (const chunk of chunks) {
        const web = chunk.web;
        const safeUri = sanitizeSafeHttpUrl(web?.uri);
        if (safeUri && !seenUris.has(safeUri)) {
          seenUris.add(safeUri);
          sources.push({
            title: (typeof web?.title === 'string' && web.title.trim()) || safeUri,
            uri: safeUri,
          });
        }
      }

      const baseNote = typeof parsed.note === 'string' ? parsed.note.trim() : '';
      const modeSuffix = usedSearch
        ? ''
        : ' (تحلیل بر پایه تصویر و کاتالوگ فنی مدل انجام شد)';

      return res.json({
        specs: filteredSpecs,
        note: `${baseNote}${modeSuffix}`.trim(),
        sources: sources.slice(0, 8),
        usedImageAnalysis: images.length > 0,
        analyzedImageCount: images.length,
        modelUsed,
      });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        'خطا در تحلیل یا دریافت مشخصات فنی از اینترنت. لطفاً دوباره تلاش کنید.'
      );
    }
  });

  app.post(
    '/api/ai-assist',
    requireAnyPermission([
      { resource: 'machines', level: 'view' },
      { resource: 'crm', level: 'edit' },
      { resource: 'baleBot', level: 'edit' },
    ]),
    async (req, res) => {
    try {
      const body = req.body as {
        task?: unknown;
        payload?: unknown;
        images?: unknown;
      };

      const task = typeof body?.task === 'string' ? body.task.trim() : '';
      const payload =
        body?.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : {};
      const images = sanitizeImages(body?.images, 2);

      const allowedTasks = new Set([
        'album-caption',
        'sales-caption',
        'overhaul-summary',
        'crm-followup',
      ]);
      if (!allowedTasks.has(task)) {
        return res.status(400).json({ error: 'نوع درخواست هوش مصنوعی معتبر نیست.' });
      }

      const ai = getGeminiClient();
      const serializedPayload = JSON.stringify(payload).slice(0, 12000);

      let systemInstruction = '';
      let userPrompt = '';

      if (task === 'album-caption') {
        systemInstruction = `شما مدیر فروش تخصصی ماشین‌آلات صنعتی چوب و MDF هستید.
وظیفه شما تنظیم یک «کپشن رسمی، یکپارچه و منظم فارسی» برای ارسال همراه با آلبوم تصاویر دستگاه در بله، واتساپ، تلگرام و ایمیل است.

ساختار و استیکرهای استاندارد الزامی (بدون علامت * یا مارک‌داون):
🏭 نام کامل مدل دستگاه
━━━━━━━━━━━━━━━━━━
🏷️ برند: ...
⚙️ نوع دستگاه: ...
📅 سال ساخت: ... (در صورت وجود)
📌 وضعیت: ... (در صورت وجود)

📋 مشخصات فنی:
▫️ عنوان مشخصه: مقدار (۴ تا ۵ مشخصه اصلی و واقعی)

💰 قیمت فروش: ... (در صورت وجود)
━━━━━━━━━━━━━━━━━━
🏢 نام شرکت
📞 تماس: شماره تماس شرکت
📍 نشانی: نشانی شرکت (در صورت وجود)

قوانین:
1. کل متن کپشن باید رسمی، مرتب و کمتر از ۸۰۰ کاراکتر باشد تا کامل در کپشن آلبوم بله جا بگیرد.
2. فقط از داده‌های واقعی ارسالی یا پلاک/ظاهر تصویر استفاده کنید و هرگز عدد یا مشخصه جعلی نسازید.
3. از علامت * دور متن استفاده نکنید و چینش خطوط و استیکرها را دقیقاً مطابق ساختار بالا نگه دارید.
4. خروجی را منحصراً به صورت JSON معتبر بدون متن اضافی برگردانید:
{
  "subject": "موضوع کوتاه ایمیل یا عنوان آلبوم دستگاه",
  "text": "متن کامل کپشن رسمی و یکپارچه (حداکثر ۸۰۰ کاراکتر)"
}`;
        userPrompt = `اطلاعات دستگاه برای تنظیم کپشن رسمی و یکپارچه:\n${serializedPayload}`;
      } else if (task === 'sales-caption') {
        systemInstruction = `شما مدیر فروش و بازاریابی فنی تجهیزات صنعتی چوب و MDF هستید.
بر اساس اطلاعات دستگاه، تصاویر (در صورت وجود)، قالب تعیین‌شده و شماره تماس شرکت، یک کپشن رسمی، منظم و یکپارچه فارسی مطابق ساختار استاندارد با استیکرهای 🏭، 🏷️، ⚙️، 📅، 📌، 📋، ▫️، 💰، 🏢 و 📞 (بدون علامت * دور متن) بنویسید.
قوانین:
1. فقط از مشخصات داده‌شده استفاده کنید و عدد یا ویژگی جعلی نسازید.
2. نام شرکت و شماره تماس شرکت را دقیقاً در بلوک پایانی درج کنید.
3. خروجی را منحصراً به صورت JSON برگردانید:
{
  "subject": "موضوع کوتاه و حرفه‌ای ایمیل به فارسی",
  "text": "متن کامل کپشن آماده ارسال"
}`;
        userPrompt = `داده‌های دستگاه و قالب شرکت:\n${serializedPayload}`;
      } else if (task === 'overhaul-summary') {
        systemInstruction = `شما مهندس سرپرست کارگاه اورهال ماشین‌آلات چوب و MDF هستید.
بر اساس مشخصات دستگاه، سوابق اورهال و تصاویر (در صورت وجود)، یک خلاصه وضعیت فنی حرفه‌ای و فهرست کوتاه توصیه‌های سرویس/کنترل کیفیت بنویسید.
خروجی منحصراً JSON:
{
  "text": "متن فارسی خلاصه وضعیت فنی و چک‌لیست پیشنهادی (۳ تا ۶ خط کوتاه)"
}`;
        userPrompt = `اطلاعات فنی و سوابق دستگاه:\n${serializedPayload}`;
      } else {
        systemInstruction = `شما کارشناس فروش B2B ماشین‌آلات صنعتی چوب و MDF هستید.
یک پیام پیگیری محترمانه، حرفه‌ای و متقاعدکننده به فارسی (مناسب واتساپ و ایمیل) برای مشتری مورد نظر با توجه به دستگاه‌های مورد علاقه او تنظیم کنید و حتماً شماره تماس شرکت را درج نمایید.
خروجی منحصراً JSON:
{
  "subject": "موضوع ایمیل پیگیری",
  "text": "متن کامل پیام پیگیری آماده ارسال"
}`;
        userPrompt = `اطلاعات مشتری، دستگاه‌های مورد علاقه و اطلاعات شرکت:\n${serializedPayload}`;
      }

      const contents =
        images.length > 0
          ? [
              ...images.map((img) => ({
                inlineData: { mimeType: img.mimeType, data: img.data },
              })),
              { text: userPrompt },
            ]
          : userPrompt;

      const { parsed, modelUsed } = await generateJsonWithCascade({
        ai,
        contents,
        systemInstruction,
        preferSearch: false,
        fastLowThinking: task === 'album-caption' || task === 'sales-caption',
      });

      const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
      const subject = typeof parsed.subject === 'string' ? parsed.subject.trim() : undefined;

      if (!text) {
        return res.status(502).json({
          error: 'پاسخ معتبری از هوش مصنوعی دریافت نشد. لطفاً دوباره تلاش کنید.',
        });
      }

      return res.json({
        text,
        subject,
        modelUsed,
      });
    } catch (err) {
      return handleGeminiError(
        res,
        err,
        'خطا در ارتباط با دستیار هوش مصنوعی. لطفاً دوباره تلاش کنید.'
      );
    }
  });

  // --- Bale Messenger Bot API (Server-Side Proxy & Runtime Token Store) ---
  interface BaleUpdateMessage {
    message_id?: number;
    chat?: {
      id: number;
      type?: string;
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
    from?: {
      id: number;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    contact?: {
      phone_number?: string;
      first_name?: string;
      last_name?: string;
      user_id?: number;
    };
    text?: string;
    caption?: string;
    photo?: unknown[];
    document?: {
      file_name?: string;
    };
    voice?: unknown;
    video?: unknown;
    location?: unknown;
    date?: number;
  }

  interface BaleUpdateEntry {
    update_id: number;
    message?: BaleUpdateMessage;
    edited_message?: BaleUpdateMessage;
    callback_query?: {
      id?: string;
      from?: BaleUpdateMessage['from'];
      message?: BaleUpdateMessage;
      data?: string;
    };
  }

  interface RuntimeSubscriber {
    id: string;
    chatId: string;
    firstName: string;
    lastName?: string;
    fullName: string;
    username?: string;
    phone?: string;
    startedAt: string;
    lastMessageAt?: string;
    lastText?: string;
    hasStartedBot: boolean;
  }

  interface RuntimeIncomingMessage {
    id: string;
    updateId: number;
    messageId?: number;
    chatId: string;
    senderName: string;
    username?: string;
    phone?: string;
    text: string;
    messageType: 'text' | 'contact' | 'photo' | 'document' | 'other';
    receivedAt: string;
    isRead: boolean;
    linkedSubscriberId?: string;
  }

  const runtimeBaleSubscribers = new Map<string, RuntimeSubscriber>(
    listBaleSubscribersDb().map((sub) => [sub.chatId, sub])
  );
  const runtimeBaleIncomingMessages = new Map<string, RuntimeIncomingMessage>(
    listBaleMessagesDb(200).map((msg) => [msg.id, msg])
  );

  const persistedBale = loadPersistedBaleConfig();
  const runtimeBaleConfig: {
    token: string | null;
    defaultChatId: string;
    lastVerifiedBot?: {
      id: number;
      firstName: string;
      username?: string;
      canJoinGroups?: boolean;
      verifiedAt: string;
    };
  } = {
    token: persistedBale.token,
    defaultChatId: persistedBale.defaultChatId,
    lastVerifiedBot: persistedBale.lastVerifiedBot,
  };

  function resolveBaleToken(): { token: string; source: 'server-memory' | 'env' | 'none' } {
    if (runtimeBaleConfig.token) {
      return { token: runtimeBaleConfig.token, source: 'server-memory' };
    }
    const envToken = (process.env.BALE_BOT_TOKEN || '').trim();
    if (envToken) {
      return { token: envToken, source: 'env' };
    }
    return { token: '', source: 'none' };
  }

  function resolveBaleDefaultChatId(): string {
    return (
      runtimeBaleConfig.defaultChatId ||
      (process.env.BALE_DEFAULT_CHAT_ID || '').trim()
    );
  }

  function isValidBaleTokenFormat(raw: string): boolean {
    return /^[A-Za-z0-9:_-]{16,180}$/.test(raw) && raw.includes(':');
  }

  function maskBaleToken(token: string): string {
    if (!token) return '';
    if (token.length <= 12) return '••••••';
    return `${token.slice(0, 6)}••••••${token.slice(-4)}`;
  }

  function normalizePersianAndArabicDigits(raw: string): string {
    return raw
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  }

  function normalizePhoneNumber(raw?: string | null): string | undefined {
    if (!raw) return undefined;
    const ascii = normalizePersianAndArabicDigits(raw).replace(/[\s\-()]/g, '');
    const match = ascii.match(/(?:\+?98|0098|0)?(9\d{9})/);
    if (match) {
      return `0${match[1]}`;
    }
    const generic = ascii.match(/\+?\d{8,15}/);
    return generic ? generic[0] : undefined;
  }

  function parseBaleUpdateIntoSubscriber(upd: BaleUpdateEntry): void {
    const msg = upd.message || upd.edited_message || upd.callback_query?.message;
    const chat = msg?.chat;
    if (!chat?.id) return;

    const chatId = String(chat.id);
    const from = upd.callback_query?.from || msg?.from;
    const firstName = (from?.first_name || chat.first_name || chat.title || 'کاربر بله').trim().slice(0, 80);
    const lastName = (from?.last_name || chat.last_name || '').trim().slice(0, 80) || undefined;
    const fullName = [firstName, lastName].filter(Boolean).join(' ').slice(0, 140);
    const username = (from?.username || chat.username || '').trim().slice(0, 80) || undefined;
    const msgIso = msg?.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString();
    const rawText =
      typeof msg?.text === 'string'
        ? msg.text.trim()
        : typeof upd.callback_query?.data === 'string'
        ? upd.callback_query.data.trim()
        : typeof msg?.caption === 'string'
        ? msg.caption.trim()
        : undefined;

    const contactPhone = normalizePhoneNumber(msg?.contact?.phone_number);
    const textPhone = rawText ? normalizePhoneNumber(rawText) : undefined;
    const detectedPhone = contactPhone || textPhone;

    const existing = runtimeBaleSubscribers.get(chatId);
    const isStart = Boolean(rawText && rawText.startsWith('/start'));
    const latestMessageIso =
      existing?.lastMessageAt && existing.lastMessageAt > msgIso ? existing.lastMessageAt : msgIso;

    const subRecord: RuntimeSubscriber = {
      id: `bale_${chatId.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      chatId,
      firstName: firstName || existing?.firstName || 'کاربر بله',
      lastName: lastName || existing?.lastName,
      fullName: fullName || existing?.fullName || `کاربر ${chatId}`,
      username: username || existing?.username,
      phone: detectedPhone || existing?.phone,
      startedAt:
        isStart || !existing?.startedAt
          ? msgIso < (existing?.startedAt || msgIso)
            ? msgIso
            : existing?.startedAt || msgIso
          : existing.startedAt,
      lastMessageAt: latestMessageIso,
      lastText: rawText
        ? rawText.slice(0, 120)
        : msg?.contact
        ? 'ارسال شماره تماس'
        : Array.isArray(msg?.photo) && msg.photo.length > 0
        ? 'ارسال تصویر'
        : msg?.document
        ? 'ارسال فایل'
        : existing?.lastText,
      hasStartedBot: Boolean(existing?.hasStartedBot || isStart || msg),
    };
    runtimeBaleSubscribers.set(chatId, subRecord);
    upsertBaleSubscriberDb(subRecord);
  }

  function parseBaleUpdateIntoIncomingMessage(upd: BaleUpdateEntry): void {
    const msg = upd.message || upd.edited_message || upd.callback_query?.message;
    const chat = msg?.chat;
    if (!chat?.id) return;

    const chatId = String(chat.id).trim().slice(0, 120);
    const from = upd.callback_query?.from || msg?.from;
    const firstName = (from?.first_name || chat.first_name || chat.title || 'کاربر بله').trim().slice(0, 80);
    const lastName = (from?.last_name || chat.last_name || '').trim().slice(0, 80) || undefined;
    const senderName = ([firstName, lastName].filter(Boolean).join(' ') || `کاربر ${chatId}`).slice(0, 240);
    const username = (from?.username || chat.username || '').trim().slice(0, 120) || undefined;
    const receivedAt = msg?.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString();

    let messageType: RuntimeIncomingMessage['messageType'] = 'text';
    let text = '';

    if (typeof upd.callback_query?.data === 'string' && upd.callback_query.data.trim()) {
      messageType = 'text';
      text = upd.callback_query.data.trim();
    } else if (msg?.contact) {
      messageType = 'contact';
      const contactNum = normalizePhoneNumber(msg.contact.phone_number) || msg.contact.phone_number;
      text = contactNum ? `ارسال شماره تماس: ${contactNum}` : 'ارسال شماره تماس در ربات';
    } else if (Array.isArray(msg?.photo) && msg.photo.length > 0) {
      messageType = 'photo';
      text =
        typeof msg.caption === 'string' && msg.caption.trim()
          ? msg.caption.trim()
          : 'ارسال تصویر در ربات';
    } else if (msg?.document) {
      messageType = 'document';
      const docLabel = msg.document.file_name ? `: ${msg.document.file_name}` : '';
      text =
        typeof msg.caption === 'string' && msg.caption.trim()
          ? msg.caption.trim()
          : `ارسال فایل${docLabel}`;
    } else if (typeof msg?.text === 'string' && msg.text.trim()) {
      messageType = 'text';
      text = msg.text.trim();
    } else if (msg?.voice) {
      messageType = 'other';
      text = 'ارسال پیام صوتی';
    } else if (msg?.video) {
      messageType = 'other';
      text = 'ارسال ویدئو';
    } else if (msg?.location) {
      messageType = 'other';
      text = 'ارسال موقعیت مکانی';
    } else {
      return;
    }

    const contactPhone = normalizePhoneNumber(msg?.contact?.phone_number);
    const textPhone = normalizePhoneNumber(text);
    const sub = runtimeBaleSubscribers.get(chatId);
    const phone = contactPhone || textPhone || sub?.phone;

    const safeChat = chatId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const msgIdPart =
      typeof msg?.message_id === 'number' && Number.isFinite(msg.message_id)
        ? String(msg.message_id)
        : `u${upd.update_id}`;
    const id = `bmsg_${safeChat}_${msgIdPart}`.slice(0, 128);
    const existing = runtimeBaleIncomingMessages.get(id);

    const msgRecord: RuntimeIncomingMessage = {
      id,
      updateId: Number.isFinite(upd.update_id) ? upd.update_id : Date.now(),
      messageId:
        typeof msg?.message_id === 'number' && Number.isFinite(msg.message_id)
          ? msg.message_id
          : undefined,
      chatId,
      senderName,
      username,
      phone: phone ? phone.slice(0, 60) : undefined,
      text: text.slice(0, 2000),
      messageType,
      receivedAt: receivedAt.slice(0, 64),
      isRead: existing?.isRead ?? false,
      linkedSubscriberId: sub?.id || `bale_${safeChat}`,
    };
    runtimeBaleIncomingMessages.set(id, msgRecord);
    upsertBaleMessageDb(msgRecord);
  }

  function listSortedRuntimeIncomingMessages(): RuntimeIncomingMessage[] {
    return Array.from(runtimeBaleIncomingMessages.values())
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 200);
  }

  async function callBaleApi<T = unknown>(
    token: string,
    method: 'getMe' | 'getUpdates' | 'sendMessage' | 'sendPhoto' | 'sendMediaGroup',
    payload?: Record<string, unknown> | FormData
  ): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number; latencyMs: number }> {
    const started = Date.now();
    const url = `https://tapi.bale.ai/bot${encodeURIComponent(token)}/${method}`;
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;

    const response = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: payload && !isFormData ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? (isFormData ? payload : JSON.stringify(payload)) : undefined,
      signal: AbortSignal.timeout(25000),
    });

    const latencyMs = Date.now() - started;
    const rawText = await response.text();
    let parsed: { ok?: boolean; result?: T; description?: string; error_code?: number } = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error(`پاسخ نامعتبر از سرور بله (کد ${response.status})`);
    }

    return {
      ok: Boolean(parsed.ok && response.ok),
      result: parsed.result,
      description: parsed.description,
      error_code: parsed.error_code ?? response.status,
      latencyMs,
    };
  }

  function extractValidatedBaleImages(
    photoBase64?: unknown,
    photosBase64?: unknown,
    maxPhotos = 20
  ): Array<{ mime: string; buffer: Buffer }> {
    const rawList: string[] = [];
    if (Array.isArray(photosBase64)) {
      for (const item of photosBase64) {
        if (typeof item === 'string' && item.trim()) rawList.push(item.trim());
      }
    }
    if (typeof photoBase64 === 'string' && photoBase64.trim() && rawList.length === 0) {
      rawList.push(photoBase64.trim());
    }

    const decoded: Array<{ mime: string; buffer: Buffer }> = [];
    for (const raw of rawList) {
      if (decoded.length >= maxPhotos) break;
      const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (match && match[2].length > 32 && match[2].length <= MAX_IMAGE_BASE64_CHARS) {
        decoded.push({
          mime: match[1],
          buffer: Buffer.from(match[2], 'base64'),
        });
      }
    }
    return decoded;
  }

  async function sendBaleSingleMessageInternal(params: {
    token: string;
    chatId: string;
    text: string;
    photoBase64?: string;
    photosBase64?: string[];
  }): Promise<{
    ok: boolean;
    messageId?: number;
    latencyMs: number;
    withPhoto: boolean;
    photoCount: number;
    albumSent: boolean;
    error?: string;
  }> {
    const { token, chatId, text, photoBase64, photosBase64 } = params;
    const images = extractValidatedBaleImages(photoBase64, photosBase64, 20);
    const captionMain = text.slice(0, 1024);
    const overflowText = text.length > 1024 ? text.slice(1024).trim() : '';

    if (images.length >= 2) {
      let totalLatency = 0;
      let firstMessageId: number | undefined;
      let allChunksOk = true;

      // Bale / Telegram media groups accept up to 10 photos per album batch
      for (let start = 0; start < images.length; start += 10) {
        const chunk = images.slice(start, start + 10);
        if (chunk.length >= 2) {
          const form = new FormData();
          form.append('chat_id', chatId);
          const mediaDescriptor = chunk.map((_img, idx) => ({
            type: 'photo',
            media: `attach://photo_${idx}`,
            ...(start === 0 && idx === 0 && captionMain ? { caption: captionMain } : {}),
          }));
          form.append('media', JSON.stringify(mediaDescriptor));
          chunk.forEach((img, idx) => {
            const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
            form.append(
              `photo_${idx}`,
              new Blob([new Uint8Array(img.buffer)], { type: img.mime }),
              `machine_${start + idx + 1}.${ext}`
            );
          });

          const groupRes = await callBaleApi<Array<{ message_id?: number }>>(
            token,
            'sendMediaGroup',
            form
          );
          totalLatency += groupRes.latencyMs;

          if (groupRes.ok) {
            if (!firstMessageId && Array.isArray(groupRes.result) && groupRes.result[0]?.message_id) {
              firstMessageId = groupRes.result[0].message_id;
            }
          } else {
            allChunksOk = false;
            break;
          }
        } else if (chunk.length === 1) {
          const singleForm = new FormData();
          singleForm.append('chat_id', chatId);
          singleForm.append('photo', new Blob([new Uint8Array(chunk[0].buffer)], { type: chunk[0].mime }), 'machine.jpg');
          const singleRes = await callBaleApi<{ message_id?: number }>(token, 'sendPhoto', singleForm);
          totalLatency += singleRes.latencyMs;
          if (!singleRes.ok) {
            allChunksOk = false;
            break;
          }
        }
      }

      if (allChunksOk) {
        if (overflowText) {
          await callBaleApi(token, 'sendMessage', { chat_id: chatId, text: overflowText }).catch(
            () => undefined
          );
        }
        return {
          ok: true,
          messageId: firstMessageId,
          latencyMs: totalLatency,
          withPhoto: true,
          photoCount: images.length,
          albumSent: true,
        };
      }

      // Sequential photo fallback if sendMediaGroup was unsupported by chat gateway
      let seqMessageId: number | undefined;
      let seqSent = 0;
      for (let i = 0; i < images.length; i++) {
        const form = new FormData();
        form.append('chat_id', chatId);
        if (i === 0 && captionMain) {
          form.append('caption', captionMain);
        }
        form.append(
          'photo',
          new Blob([new Uint8Array(images[i].buffer)], { type: images[i].mime }),
          `machine_${i + 1}.jpg`
        );
        const pRes = await callBaleApi<{ message_id?: number }>(token, 'sendPhoto', form);
        totalLatency += pRes.latencyMs;
        if (pRes.ok) {
          seqSent++;
          if (!seqMessageId) seqMessageId = pRes.result?.message_id;
        }
      }

      if (seqSent > 0) {
        if (overflowText) {
          await callBaleApi(token, 'sendMessage', { chat_id: chatId, text: overflowText }).catch(
            () => undefined
          );
        }
        return {
          ok: true,
          messageId: seqMessageId,
          latencyMs: totalLatency,
          withPhoto: true,
          photoCount: seqSent,
          albumSent: false,
        };
      }
    }

    if (images.length === 1) {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', captionMain);
      form.append('photo', new Blob([new Uint8Array(images[0].buffer)], { type: images[0].mime }), 'machine.jpg');

      const photoRes = await callBaleApi<{ message_id?: number }>(token, 'sendPhoto', form);
      if (photoRes.ok) {
        if (overflowText) {
          await callBaleApi(token, 'sendMessage', { chat_id: chatId, text: overflowText }).catch(
            () => undefined
          );
        }
        return {
          ok: true,
          messageId: photoRes.result?.message_id,
          latencyMs: photoRes.latencyMs,
          withPhoto: true,
          photoCount: 1,
          albumSent: false,
        };
      }
    }

    const sendRes = await callBaleApi<{ message_id?: number; date?: number }>(
      token,
      'sendMessage',
      {
        chat_id: chatId,
        text,
      }
    );

    if (!sendRes.ok) {
      return {
        ok: false,
        latencyMs: sendRes.latencyMs,
        withPhoto: false,
        photoCount: 0,
        albumSent: false,
        error: sendRes.description || 'ارسال پیام توسط ربات بله با خطا مواجه شد.',
      };
    }

    return {
      ok: true,
      messageId: sendRes.result?.message_id,
      latencyMs: sendRes.latencyMs,
      withPhoto: false,
      photoCount: 0,
      albumSent: false,
    };
  }

  app.get(
    '/api/bale/status',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
      { resource: 'machines', level: 'view' },
      { resource: 'sendHistory', level: 'view' },
    ]),
    (_req, res) => {
      const { token, source } = resolveBaleToken();
      return res.json({
        configured: Boolean(token),
        tokenMasked: maskBaleToken(token),
        source,
        defaultChatId: resolveBaleDefaultChatId(),
        botInfo: runtimeBaleConfig.lastVerifiedBot || null,
        cachedSubscribersCount: runtimeBaleSubscribers.size,
      });
    }
  );

  app.post('/api/bale/config', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        token?: unknown;
        defaultChatId?: unknown;
        clearToken?: unknown;
      };

      if (body?.clearToken === true) {
        runtimeBaleConfig.token = null;
        runtimeBaleConfig.lastVerifiedBot = undefined;
      }

      if (typeof body?.defaultChatId === 'string') {
        const cleanedChat = body.defaultChatId.trim().slice(0, 120);
        if (cleanedChat && !/^(@[A-Za-z0-9_]{3,80}|-?[0-9]{3,30})$/.test(cleanedChat)) {
          return res.status(400).json({
            error: 'فرمت Chat ID معتبر نیست. از شناسه عددی (مثلاً 123456789) یا نام کانال (@channel) استفاده کنید.',
          });
        }
        runtimeBaleConfig.defaultChatId = cleanedChat;
      }

      if (typeof body?.token === 'string' && body.token.trim()) {
        const cleanedToken = body.token.trim();
        if (!isValidBaleTokenFormat(cleanedToken)) {
          return res.status(400).json({
            error: 'فرمت توکن ربات بله معتبر نیست. توکن باید شامل شناسه و کلید بدون فاصله یا کاراکتر اضافه باشد.',
          });
        }
        runtimeBaleConfig.token = cleanedToken;
        runtimeBaleConfig.lastVerifiedBot = undefined;

        try {
          const check = await callBaleApi<{
            id: number;
            first_name?: string;
            username?: string;
            can_join_groups?: boolean;
          }>(cleanedToken, 'getMe');
          if (check.ok && check.result) {
            runtimeBaleConfig.lastVerifiedBot = {
              id: check.result.id,
              firstName: check.result.first_name || 'ربات بله',
              username: check.result.username,
              canJoinGroups: check.result.can_join_groups,
              verifiedAt: new Date().toISOString(),
            };
          } else {
            return res.status(400).json({
              error: check.description || 'توکن توسط سرور بله تایید نشد. لطفاً توکن را بررسی کنید.',
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطا در ارتباط با سرور بله';
          return res.status(502).json({ error: `توکن ذخیره شد اما تست اتصال برقرار نشد: ${msg}` });
        }
      }

      savePersistedBaleConfig({
        token: runtimeBaleConfig.token,
        defaultChatId: runtimeBaleConfig.defaultChatId,
        lastVerifiedBot: runtimeBaleConfig.lastVerifiedBot,
      });

      const active = resolveBaleToken();
      return res.json({
        configured: Boolean(active.token),
        tokenMasked: maskBaleToken(active.token),
        source: active.source,
        defaultChatId: resolveBaleDefaultChatId(),
        botInfo: runtimeBaleConfig.lastVerifiedBot || null,
        cachedSubscribersCount: runtimeBaleSubscribers.size,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'خطا در ثبت پیکربندی ربات بله',
      });
    }
  });

  app.post(
    '/api/bale/test-connection',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
    ]),
    async (_req, res) => {
    const { token, source } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({
        error: 'هنوز توکن ربات بله ثبت نشده است. ابتدا توکن را وارد و ذخیره کنید.',
      });
    }

    try {
      const check = await callBaleApi<{
        id: number;
        first_name?: string;
        username?: string;
        can_join_groups?: boolean;
      }>(token, 'getMe');

      if (!check.ok || !check.result) {
        return res.status(401).json({
          error: check.description || 'اتصال به ربات بله ناموفق بود. صحت توکن را بررسی کنید.',
        });
      }

      const botInfo = {
        id: check.result.id,
        firstName: check.result.first_name || 'ربات بله',
        username: check.result.username,
        canJoinGroups: check.result.can_join_groups,
        verifiedAt: new Date().toISOString(),
      };
      runtimeBaleConfig.lastVerifiedBot = botInfo;

      return res.json({
        ok: true,
        source,
        latencyMs: check.latencyMs,
        botInfo,
      });
    } catch (err) {
      return res.status(502).json({
        error:
          err instanceof Error
            ? `خطا در ارتباط با API بله: ${err.message}`
            : 'ارتباط با سرویس پیام‌رسان بله برقرار نشد.',
      });
    }
  });

  app.post(
    '/api/bale/get-updates',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
    ]),
    async (_req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({ error: 'توکن ربات بله تنظیم نشده است.' });
    }

    try {
      const updatesRes = await callBaleApi<BaleUpdateEntry[]>(token, 'getUpdates', { limit: 100 });

      if (!updatesRes.ok || !Array.isArray(updatesRes.result)) {
        return res.status(400).json({
          error: updatesRes.description || 'دریافت پیام‌های اخیر ربات ناموفق بود.',
        });
      }

      const chatMap = new Map<
        string,
        { chatId: string; label: string; username?: string; type: string; lastText?: string }
      >();

      for (const upd of updatesRes.result) {
        parseBaleUpdateIntoSubscriber(upd);
        parseBaleUpdateIntoIncomingMessage(upd);
        const chat = upd.message?.chat;
        if (!chat?.id) continue;
        const idStr = String(chat.id);
        const displayName =
          chat.title ||
          [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
          (chat.username ? `@${chat.username}` : `چت ${idStr}`);
        chatMap.set(idStr, {
          chatId: idStr,
          label: displayName,
          username: chat.username,
          type: chat.type || 'private',
          lastText: upd.message?.text?.slice(0, 80),
        });
      }

      return res.json({
        ok: true,
        chats: Array.from(chatMap.values()),
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در دریافت لیست گفتگوهای ربات بله',
      });
    }
  });

  app.post(
    '/api/bale/sync-subscribers',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
    ]),
    async (_req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({
        error: 'توکن ربات بله تنظیم نشده است. ابتدا توکن ربات را ثبت کنید.',
      });
    }

    try {
      const updatesRes = await callBaleApi<BaleUpdateEntry[]>(token, 'getUpdates', { limit: 100 });
      if (!updatesRes.ok || !Array.isArray(updatesRes.result)) {
        return res.status(400).json({
          error: updatesRes.description || 'دریافت لیست کاربران استارت‌کننده از بله ناموفق بود.',
        });
      }

      const touchedIds = new Set<string>();
      for (const upd of updatesRes.result) {
        const msg = upd.message || upd.edited_message || upd.callback_query?.message;
        if (msg?.chat?.id) touchedIds.add(String(msg.chat.id));
        parseBaleUpdateIntoSubscriber(upd);
        parseBaleUpdateIntoIncomingMessage(upd);
      }

      return res.json({
        ok: true,
        subscribers: Array.from(runtimeBaleSubscribers.values()),
        incomingMessages: listSortedRuntimeIncomingMessages(),
        updatesScanned: updatesRes.result.length,
        activeChatsInUpdates: touchedIds.size,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در همگام‌سازی مخاطبین ربات بله',
      });
    }
  });

  app.post(
    '/api/bale/incoming-messages',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
    ]),
    async (_req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({
        error: 'توکن ربات بله تنظیم نشده است. ابتدا توکن ربات را ثبت کنید.',
      });
    }

    try {
      const updatesRes = await callBaleApi<BaleUpdateEntry[]>(token, 'getUpdates', { limit: 100 });
      if (!updatesRes.ok || !Array.isArray(updatesRes.result)) {
        return res.status(400).json({
          error: updatesRes.description || 'دریافت پیام‌های دریافتی ربات بله ناموفق بود.',
        });
      }

      for (const upd of updatesRes.result) {
        parseBaleUpdateIntoSubscriber(upd);
        parseBaleUpdateIntoIncomingMessage(upd);
      }

      return res.json({
        ok: true,
        subscribers: Array.from(runtimeBaleSubscribers.values()),
        messages: listSortedRuntimeIncomingMessages(),
        updatesScanned: updatesRes.result.length,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در دریافت پیام‌های ربات بله',
      });
    }
  });

  const baleSseClients = new Set<express.Response>();
  let baleSsePollTimer: ReturnType<typeof setInterval> | null = null;
  let baleSseHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let baleSsePollInFlight = false;
  let lastBaleBroadcastSignature = '';

  function buildBaleLivePayload() {
    const { token } = resolveBaleToken();
    const subscribers = Array.from(runtimeBaleSubscribers.values()).sort((a, b) =>
      (b.lastMessageAt || b.startedAt).localeCompare(a.lastMessageAt || a.startedAt)
    );
    const messages = listSortedRuntimeIncomingMessages();
    const maxSubTime = subscribers[0]?.lastMessageAt || subscribers[0]?.startedAt || '';
    const maxMsgId = messages[0]?.id || '';
    const maxMsgTime = messages[0]?.receivedAt || '';
    const signature = `${Boolean(token)}|${subscribers.length}|${maxSubTime}|${messages.length}|${maxMsgId}|${maxMsgTime}`;

    return {
      signature,
      data: {
        configured: Boolean(token),
        subscribers,
        messages,
        syncedAt: new Date().toISOString(),
      },
    };
  }

  function writeBaleSseEvent(res: express.Response, eventName: string, payload: unknown): void {
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      baleSseClients.delete(res);
    }
  }

  async function pollBaleAndBroadcast(forceEmit = false): Promise<void> {
    if (baleSsePollInFlight || baleSseClients.size === 0) return;
    const { token } = resolveBaleToken();
    if (!token) {
      if (forceEmit) {
        const snapshot = buildBaleLivePayload();
        lastBaleBroadcastSignature = snapshot.signature;
        for (const client of baleSseClients) {
          writeBaleSseEvent(client, 'bale_sync', snapshot.data);
        }
      }
      return;
    }

    baleSsePollInFlight = true;
    try {
      const updatesRes = await callBaleApi<BaleUpdateEntry[]>(token, 'getUpdates', { limit: 100 });
      if (updatesRes.ok && Array.isArray(updatesRes.result)) {
        for (const upd of updatesRes.result) {
          parseBaleUpdateIntoSubscriber(upd);
          parseBaleUpdateIntoIncomingMessage(upd);
        }
      }

      const snapshot = buildBaleLivePayload();
      if (forceEmit || snapshot.signature !== lastBaleBroadcastSignature) {
        lastBaleBroadcastSignature = snapshot.signature;
        for (const client of baleSseClients) {
          writeBaleSseEvent(client, 'bale_sync', snapshot.data);
        }
      }
    } catch {
      // Keep SSE loop resilient across transient Bale gateway timeouts
    } finally {
      baleSsePollInFlight = false;
    }
  }

  function ensureBaleSseTimers(): void {
    if (!baleSsePollTimer) {
      baleSsePollTimer = setInterval(() => {
        void pollBaleAndBroadcast(false);
      }, 10000);
    }
    if (!baleSseHeartbeatTimer) {
      baleSseHeartbeatTimer = setInterval(() => {
        for (const client of baleSseClients) {
          try {
            client.write(': ping\n\n');
          } catch {
            baleSseClients.delete(client);
          }
        }
        if (baleSseClients.size === 0) {
          stopBaleSseTimers();
        }
      }, 25000);
    }
  }

  function stopBaleSseTimers(): void {
    if (baleSsePollTimer) {
      clearInterval(baleSsePollTimer);
      baleSsePollTimer = null;
    }
    if (baleSseHeartbeatTimer) {
      clearInterval(baleSseHeartbeatTimer);
      baleSseHeartbeatTimer = null;
    }
  }

  app.get(
    '/api/bale/stream',
    requireAnyPermission([
      { resource: 'baleBot', level: 'view' },
      { resource: 'crm', level: 'view' },
    ]),
    (req: AuthenticatedRequest, res) => {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      baleSseClients.add(res);
      const initial = buildBaleLivePayload();
      lastBaleBroadcastSignature = initial.signature;
      writeBaleSseEvent(res, 'bale_sync', initial.data);

      ensureBaleSseTimers();
      void pollBaleAndBroadcast(false);

      const authWatchTimer = setInterval(() => {
        if (!resolveAuthenticatedUser(req).user) {
          clearInterval(authWatchTimer);
          baleSseClients.delete(res);
          try {
            res.end();
          } catch {
            // ignore
          }
        }
      }, 15000);

      req.on('close', () => {
        clearInterval(authWatchTimer);
        baleSseClients.delete(res);
        if (baleSseClients.size === 0) {
          stopBaleSseTimers();
        }
      });
    }
  );

  app.post(
    '/api/bale/request-contact',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'crm', level: 'edit' },
    ]),
    async (req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({ error: 'توکن ربات بله تنظیم نشده است.' });
    }

    const body = req.body as { chatId?: unknown; promptText?: unknown };
    const chatId = typeof body?.chatId === 'string' ? body.chatId.trim().slice(0, 120) : '';
    if (!chatId || !/^-?[0-9]{3,30}$/.test(chatId)) {
      return res.status(400).json({
        error: 'درخواست شماره تماس فقط برای شناسه‌های کاربری عددی بله قابل ارسال است.',
      });
    }

    const text =
      typeof body?.promptText === 'string' && body.promptText.trim()
        ? body.promptText.trim().slice(0, 1000)
        : 'سلام! برای ثبت شماره تماس شما در لیست اطلاع‌رسانی و ارسال مشخصات دستگاه‌ها، لطفاً روی دکمه «📱 ارسال شماره تماس من» در پایین صفحه بزنید یا شماره موبایل خود را ارسال کنید.';

    try {
      const sendRes = await callBaleApi<{ message_id?: number }>(token, 'sendMessage', {
        chat_id: chatId,
        text,
        reply_markup: {
          keyboard: [[{ text: '📱 ارسال شماره تماس من', request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });

      if (!sendRes.ok) {
        return res.status(400).json({
          error: sendRes.description || 'ارسال درخواست شماره تماس با خطا مواجه شد.',
        });
      }

      return res.json({
        ok: true,
        chatId,
        messageId: sendRes.result?.message_id,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در ارسال دکمه درخواست شماره تماس',
      });
    }
  });

  app.post(
    '/api/bale/send-message',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'crm', level: 'edit' },
      { resource: 'machines', level: 'edit' },
    ]),
    async (req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({
        error: 'توکن ربات بله تنظیم نشده است. لطفاً ابتدا توکن را در بخش اتصالات بله ذخیره کنید.',
      });
    }

    const body = req.body as {
      chatId?: unknown;
      text?: unknown;
      photoBase64?: unknown;
      photosBase64?: unknown;
    };

    const chatId = (
      typeof body?.chatId === 'string' && body.chatId.trim()
        ? body.chatId.trim()
        : resolveBaleDefaultChatId()
    ).slice(0, 120);

    if (!chatId || !/^(@[A-Za-z0-9_]{3,80}|-?[0-9]{3,30})$/.test(chatId)) {
      return res.status(400).json({
        error: 'شناسه گفتگو (Chat ID) معتبر وارد نشده است. ابتدا شناسه چت یا کانال مقصد را وارد کنید.',
      });
    }

    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 4096) : '';
    if (!text) {
      return res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
    }

    try {
      const result = await sendBaleSingleMessageInternal({
        token,
        chatId,
        text,
        photoBase64: typeof body?.photoBase64 === 'string' ? body.photoBase64 : undefined,
        photosBase64: Array.isArray(body?.photosBase64)
          ? (body.photosBase64 as string[])
          : undefined,
      });

      if (!result.ok) {
        return res.status(400).json({ error: result.error });
      }

      return res.json({
        ok: true,
        messageId: result.messageId,
        chatId,
        latencyMs: result.latencyMs,
        sentAt: new Date().toISOString(),
        withPhoto: result.withPhoto,
        photoCount: result.photoCount,
        albumSent: result.albumSent,
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در ارسال پیام به ربات بله',
      });
    }
  });

  app.post(
    '/api/bale/send-bulk',
    requireAnyPermission([
      { resource: 'baleBot', level: 'edit' },
      { resource: 'crm', level: 'edit' },
      { resource: 'machines', level: 'edit' },
    ]),
    async (req, res) => {
    const { token } = resolveBaleToken();
    if (!token) {
      return res.status(400).json({
        error: 'توکن ربات بله تنظیم نشده است. لطفاً ابتدا توکن ربات را ذخیره کنید.',
      });
    }

    const body = req.body as {
      recipients?: unknown;
      text?: unknown;
      photoBase64?: unknown;
      photosBase64?: unknown;
    };

    const rawRecipients = Array.isArray(body?.recipients) ? body.recipients.slice(0, 50) : [];
    const recipients = rawRecipients
      .filter(
        (r): r is { chatId: string; name?: string; phone?: string } =>
          Boolean(r) &&
          typeof r === 'object' &&
          typeof (r as { chatId?: unknown }).chatId === 'string' &&
          /^(@[A-Za-z0-9_]{3,80}|-?[0-9]{3,30})$/.test((r as { chatId: string }).chatId.trim())
      )
      .map((r) => ({
        chatId: r.chatId.trim(),
        name: typeof r.name === 'string' ? r.name.trim().slice(0, 120) : '',
        phone: typeof r.phone === 'string' ? r.phone.trim().slice(0, 40) : '',
      }));

    if (recipients.length === 0) {
      return res.status(400).json({
        error: 'حداقل یک مخاطب با شناسه گفتگو (Chat ID) معتبر انتخاب کنید.',
      });
    }

    const baseText = typeof body?.text === 'string' ? body.text.trim().slice(0, 4096) : '';
    if (!baseText) {
      return res.status(400).json({ error: 'متن پیام نمی‌تواند خالی باشد.' });
    }

    const photoBase64 = typeof body?.photoBase64 === 'string' ? body.photoBase64 : undefined;
    const photosBase64 = Array.isArray(body?.photosBase64)
      ? (body.photosBase64 as string[])
      : undefined;

    try {
      const results: Array<{
        chatId: string;
        name: string;
        ok: boolean;
        messageId?: number;
        photoCount?: number;
        albumSent?: boolean;
        error?: string;
      }> = [];

      for (let i = 0; i < recipients.length; i++) {
        const rec = recipients[i];
        const isChannelOrGroup = rec.chatId.startsWith('@') || rec.chatId.startsWith('-');
        const safeName =
          rec.name && (!isChannelOrGroup || rec.name !== rec.chatId)
            ? rec.name
            : 'مشتری گرامی';
        const personalizedText = baseText
          .replace(/\{\{\s*name\s*\}\}/gi, safeName)
          .replace(/\{\{\s*phone\s*\}\}/gi, rec.phone || '');

        try {
          const sent = await sendBaleSingleMessageInternal({
            token,
            chatId: rec.chatId,
            text: personalizedText,
            photoBase64,
            photosBase64,
          });
          results.push({
            chatId: rec.chatId,
            name: rec.name || rec.chatId,
            ok: sent.ok,
            messageId: sent.messageId,
            photoCount: sent.photoCount,
            albumSent: sent.albumSent,
            error: sent.error,
          });
        } catch (err) {
          results.push({
            chatId: rec.chatId,
            name: rec.name || rec.chatId,
            ok: false,
            error: err instanceof Error ? err.message : 'خطای ارتباطی',
          });
        }

        if (i < recipients.length - 1) {
          await new Promise((r) => setTimeout(r, 150));
        }
      }

      const sentCount = results.filter((r) => r.ok).length;
      return res.json({
        ok: sentCount > 0,
        sentCount,
        failedCount: results.length - sentCount,
        results,
        sentAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در ارسال گروهی/موردی پیام‌ها',
      });
    }
  });

  app.all('/api/*', (_req, res) => {
    return res.status(404).json({ error: 'مسیر سرویس یافت نشد.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RCG Machine Manager server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
