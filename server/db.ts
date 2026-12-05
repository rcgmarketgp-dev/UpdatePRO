import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import type {
  ActivityLogEntry,
  AdminUserRecord,
  AppSettings,
  AuthUser,
  BaleIncomingMessage,
  BaleSendHistoryEntry,
  BaleSubscriber,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MaintenanceReminder,
  StatusDefinition,
} from '../src/types';
import {
  DEFAULT_FIELDS,
  DEFAULT_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_STATUSES,
  DEMO_ACTIVITY,
  DEMO_CUSTOMERS,
  DEMO_MACHINES,
  DEMO_REMINDERS,
} from '../src/utils/defaults';
import {
  EMPTY_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  PERMISSION_RESOURCES,
  PermissionMatrix,
  RolePresetKey,
  detectRolePreset,
  sanitizePermissions,
} from '../src/utils/permissions';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'rcg-app.sqlite');

export interface DbUserInternal extends AdminUserRecord {
  passwordHash: string;
  tokenVersion: number;
}

export interface PersistedBaleConfig {
  token: string | null;
  defaultChatId: string;
  lastVerifiedBot?: {
    id: number;
    firstName: string;
    username?: string;
    canJoinGroups?: boolean;
    verifiedAt: string;
  };
}

let dbInstance: DatabaseSync | null = null;

function openDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS server_secrets (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      username_lower TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      role_preset TEXT NOT NULL DEFAULT 'viewer',
      must_change_password INTEGER NOT NULL DEFAULT 0,
      token_version INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_permissions (
      user_id TEXT NOT NULL,
      resource TEXT NOT NULL,
      level TEXT NOT NULL,
      PRIMARY KEY (user_id, resource),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      jti TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_version INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS login_attempts (
      scope_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      first_attempt_at INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS machines (
      id TEXT PRIMARY KEY,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      due_date TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bale_subscribers (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL UNIQUE,
      last_activity TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bale_messages (
      id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bale_send_history (
      id TEXT PRIMARY KEY,
      sent_at TEXT NOT NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      data_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspace_meta (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  seedInitialData(db);
  return db;
}

function seedInitialData(db: DatabaseSync): void {
  const seededRow = db
    .prepare('SELECT value_json FROM workspace_meta WHERE key = ?')
    .get('seeded_v1') as { value_json: string } | undefined;

  const now = new Date().toISOString();

  if (!seededRow) {
    db.exec('BEGIN');
    try {
      const upsertMeta = db.prepare(
        'INSERT OR REPLACE INTO workspace_meta (key, value_json, updated_at) VALUES (?, ?, ?)'
      );
      upsertMeta.run('fields', JSON.stringify(DEFAULT_FIELDS), now);
      upsertMeta.run('presets', JSON.stringify(DEFAULT_PRESETS), now);
      upsertMeta.run('statuses', JSON.stringify(DEFAULT_STATUSES), now);
      upsertMeta.run('settings', JSON.stringify(DEFAULT_SETTINGS), now);

      const upsertMachine = db.prepare(
        'INSERT OR IGNORE INTO machines (id, is_deleted, updated_at, data_json) VALUES (?, ?, ?, ?)'
      );
      for (const m of DEMO_MACHINES) {
        upsertMachine.run(m.id, m.isDeleted ? 1 : 0, m.updatedAt || now, JSON.stringify(m));
      }

      const upsertCustomer = db.prepare(
        'INSERT OR IGNORE INTO customers (id, created_at, data_json) VALUES (?, ?, ?)'
      );
      for (const c of DEMO_CUSTOMERS) {
        upsertCustomer.run(c.id, c.createdAt || now, JSON.stringify(c));
      }

      const upsertReminder = db.prepare(
        'INSERT OR IGNORE INTO reminders (id, due_date, data_json) VALUES (?, ?, ?)'
      );
      for (const r of DEMO_REMINDERS) {
        upsertReminder.run(r.id, r.dueDate || now, JSON.stringify(r));
      }

      const upsertActivity = db.prepare(
        'INSERT OR IGNORE INTO activity_logs (id, timestamp, data_json) VALUES (?, ?, ?)'
      );
      for (const a of DEMO_ACTIVITY) {
        upsertActivity.run(a.id, a.timestamp || now, JSON.stringify(a));
      }

      upsertMeta.run('seeded_v1', JSON.stringify({ seededAt: now }), now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  // Optional env-based first admin seeding (only if INITIAL_ADMIN_PASSWORD is supplied in env)
  const envPassword = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
  if (envPassword) {
    const adminRow = db
      .prepare('SELECT COUNT(*) as cnt FROM users WHERE is_admin = 1')
      .get() as { cnt: number };
    if (adminRow.cnt === 0) {
      const envUsername = (process.env.INITIAL_ADMIN_USERNAME || 'admin').trim() || 'admin';
      const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
      const passwordHash = bcrypt.hashSync(envPassword, 12);
      db.prepare(
        `INSERT INTO users (
          id, username, username_lower, display_name, password_hash,
          is_admin, is_active, role_preset, must_change_password, token_version,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 1, 1, 'admin', 1, 1, ?, ?)`
      ).run(id, envUsername, envUsername.toLowerCase(), 'مدیر سامانه', passwordHash, now, now);
    }
  }
}

export function getDb(): DatabaseSync {
  return openDb();
}

export function getOrCreateJwtSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || process.env.JWT_SECRET || '').trim();
  if (envSecret && envSecret.length >= 24) {
    return envSecret;
  }
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM server_secrets WHERE key = ?')
    .get('jwt_secret') as { value: string } | undefined;
  if (row?.value) {
    return row.value;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO server_secrets (key, value, updated_at) VALUES (?, ?, ?)'
  ).run('jwt_secret', generated, now);
  return generated;
}

// --- Persisted Bale Config ---
export function loadPersistedBaleConfig(): PersistedBaleConfig {
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM server_secrets WHERE key = ?')
    .get('bale_config') as { value: string } | undefined;
  if (!row?.value) {
    return { token: null, defaultChatId: '' };
  }
  try {
    const parsed = JSON.parse(row.value) as Partial<PersistedBaleConfig>;
    return {
      token: typeof parsed.token === 'string' && parsed.token ? parsed.token : null,
      defaultChatId: typeof parsed.defaultChatId === 'string' ? parsed.defaultChatId : '',
      lastVerifiedBot: parsed.lastVerifiedBot,
    };
  } catch {
    return { token: null, defaultChatId: '' };
  }
}

export function savePersistedBaleConfig(config: PersistedBaleConfig): void {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO server_secrets (key, value, updated_at) VALUES (?, ?, ?)'
  ).run('bale_config', JSON.stringify(config), new Date().toISOString());
}

// --- Users & Permissions ---
interface RawUserRow {
  id: string;
  username: string;
  username_lower: string;
  display_name: string;
  password_hash: string;
  is_admin: number;
  is_active: number;
  role_preset: string;
  must_change_password: number;
  token_version: number;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function loadUserPermissions(db: DatabaseSync, userId: string, isAdmin: boolean): PermissionMatrix {
  if (isAdmin) return { ...FULL_ADMIN_PERMISSIONS };
  const rows = db
    .prepare('SELECT resource, level FROM user_permissions WHERE user_id = ?')
    .all(userId) as Array<{ resource: string; level: string }>;
  const raw: Record<string, string> = {};
  for (const r of rows) {
    raw[r.resource] = r.level;
  }
  return sanitizePermissions(raw);
}

function hydrateUserRow(db: DatabaseSync, row: RawUserRow): DbUserInternal {
  const isAdmin = row.is_admin === 1;
  const permissions = loadUserPermissions(db, row.id, isAdmin);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    isAdmin,
    isActive: row.is_active === 1,
    rolePreset: isAdmin
      ? 'admin'
      : ((['viewer', 'sales', 'technician', 'operator', 'custom'].includes(row.role_preset)
          ? row.role_preset
          : detectRolePreset(permissions)) as RolePresetKey),
    mustChangePassword: row.must_change_password === 1,
    tokenVersion: row.token_version,
    permissions,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPublicAuthUser(user: DbUserInternal): AuthUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    isAdmin: user.isAdmin,
    isActive: user.isActive,
    rolePreset: user.rolePreset,
    mustChangePassword: user.mustChangePassword,
    permissions: user.permissions,
    lastLoginAt: user.lastLoginAt ?? null,
    createdAt: user.createdAt,
  };
}

export function toAdminUserRecord(user: DbUserInternal): AdminUserRecord {
  return {
    ...toPublicAuthUser(user),
    updatedAt: user.updatedAt,
  };
}

export function hasAnyAdmin(): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT COUNT(*) as cnt FROM users WHERE is_admin = 1')
    .get() as { cnt: number };
  return row.cnt > 0;
}

export function findUserByUsername(username: string): DbUserInternal | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE username_lower = ?')
    .get(username.trim().toLowerCase()) as RawUserRow | undefined;
  return row ? hydrateUserRow(db, row) : null;
}

export function findUserById(userId: string): DbUserInternal | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as RawUserRow | undefined;
  return row ? hydrateUserRow(db, row) : null;
}

export function listAllUsers(): AdminUserRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM users ORDER BY is_admin DESC, created_at DESC')
    .all() as unknown as RawUserRow[];
  return rows.map((row) => toAdminUserRecord(hydrateUserRow(db, row)));
}

function writeUserPermissions(db: DatabaseSync, userId: string, permissions: PermissionMatrix): void {
  db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(userId);
  const insertPerm = db.prepare(
    'INSERT INTO user_permissions (user_id, resource, level) VALUES (?, ?, ?)'
  );
  for (const meta of PERMISSION_RESOURCES) {
    insertPerm.run(userId, meta.key, permissions[meta.key] ?? 'none');
  }
}

export function createUserAccount(input: {
  username: string;
  displayName: string;
  password: string;
  isAdmin: boolean;
  isActive: boolean;
  rolePreset?: RolePresetKey | 'admin';
  mustChangePassword?: boolean;
  permissions?: Partial<PermissionMatrix>;
}): DbUserInternal {
  const db = getDb();
  const username = input.username.trim();
  const usernameLower = username.toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE username_lower = ?')
    .get(usernameLower) as { id: string } | undefined;
  if (existing) {
    throw new Error('USERNAME_EXISTS');
  }

  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(input.password, 12);
  const permissions = input.isAdmin
    ? { ...FULL_ADMIN_PERMISSIONS }
    : sanitizePermissions(input.permissions ?? EMPTY_PERMISSIONS);
  const rolePreset = input.isAdmin
    ? 'admin'
    : input.rolePreset && input.rolePreset !== 'admin'
    ? input.rolePreset
    : detectRolePreset(permissions);

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO users (
        id, username, username_lower, display_name, password_hash,
        is_admin, is_active, role_preset, must_change_password, token_version,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      id,
      username,
      usernameLower,
      input.displayName.trim(),
      passwordHash,
      input.isAdmin ? 1 : 0,
      input.isActive ? 1 : 0,
      rolePreset,
      input.mustChangePassword ? 1 : 0,
      now,
      now
    );

    if (!input.isAdmin) {
      writeUserPermissions(db, id, permissions);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = findUserById(id);
  if (!created) throw new Error('USER_CREATE_FAILED');
  return created;
}

export function updateUserAccount(
  userId: string,
  patch: {
    displayName?: string;
    username?: string;
    isActive?: boolean;
    rolePreset?: RolePresetKey;
    mustChangePassword?: boolean;
    permissions?: Partial<PermissionMatrix>;
  }
): { user: DbUserInternal; sessionsRevoked: boolean } {
  const db = getDb();
  const existing = findUserById(userId);
  if (!existing) throw new Error('USER_NOT_FOUND');

  const now = new Date().toISOString();
  const nextUsername = patch.username !== undefined ? patch.username.trim() : existing.username;
  const nextUsernameLower = nextUsername.toLowerCase();

  if (nextUsernameLower !== existing.username.toLowerCase()) {
    const dup = db
      .prepare('SELECT id FROM users WHERE username_lower = ? AND id != ?')
      .get(nextUsernameLower, userId) as { id: string } | undefined;
    if (dup) throw new Error('USERNAME_EXISTS');
  }

  const nextDisplayName =
    patch.displayName !== undefined ? patch.displayName.trim() : existing.displayName;
  const nextIsActive =
    existing.isAdmin ? true : patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive;
  const nextMustChange =
    patch.mustChangePassword !== undefined
      ? Boolean(patch.mustChangePassword)
      : existing.mustChangePassword;

  const nextPermissions = existing.isAdmin
    ? { ...FULL_ADMIN_PERMISSIONS }
    : patch.permissions
    ? sanitizePermissions(patch.permissions)
    : existing.permissions;

  const nextPreset = existing.isAdmin
    ? 'admin'
    : patch.rolePreset || detectRolePreset(nextPermissions);

  const deactivated = existing.isActive && !nextIsActive;
  const nextTokenVersion = deactivated ? existing.tokenVersion + 1 : existing.tokenVersion;

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE users
       SET username = ?, username_lower = ?, display_name = ?,
           is_active = ?, role_preset = ?, must_change_password = ?,
           token_version = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextUsername,
      nextUsernameLower,
      nextDisplayName,
      nextIsActive ? 1 : 0,
      nextPreset,
      nextMustChange ? 1 : 0,
      nextTokenVersion,
      now,
      userId
    );

    if (!existing.isAdmin && patch.permissions) {
      writeUserPermissions(db, userId, nextPermissions);
    }

    if (deactivated) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
        now,
        userId
      );
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = findUserById(userId);
  if (!updated) throw new Error('USER_NOT_FOUND');
  return { user: updated, sessionsRevoked: deactivated };
}

export function resetUserPasswordAccount(
  userId: string,
  newPassword: string,
  mustChangePassword: boolean
): DbUserInternal {
  const db = getDb();
  const existing = findUserById(userId);
  if (!existing) throw new Error('USER_NOT_FOUND');

  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(newPassword, 12);
  const nextVersion = existing.tokenVersion + 1;

  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE users
       SET password_hash = ?, must_change_password = ?, token_version = ?, updated_at = ?
       WHERE id = ?`
    ).run(passwordHash, mustChangePassword ? 1 : 0, nextVersion, now, userId);

    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
      now,
      userId
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = findUserById(userId);
  if (!updated) throw new Error('USER_NOT_FOUND');
  return updated;
}

export function deleteUserAccount(userId: string): boolean {
  const db = getDb();
  const existing = findUserById(userId);
  if (!existing) return false;
  if (existing.isAdmin) throw new Error('CANNOT_DELETE_ADMIN');

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
      now,
      userId
    );
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return true;
}

export function recordUserLoginTimestamp(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId
  );
}

// --- Sessions ---
export function createSessionRecord(params: {
  jti: string;
  userId: string;
  tokenVersion: number;
  expiresAtMs: number;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare(
    'INSERT INTO sessions (jti, user_id, token_version, expires_at, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)'
  ).run(params.jti, params.userId, params.tokenVersion, params.expiresAtMs, now);
}

export function isSessionActive(jti: string, userId: string, tokenVersion: number): boolean {
  const db = getDb();
  const row = db
    .prepare('SELECT user_id, token_version, expires_at, revoked_at FROM sessions WHERE jti = ?')
    .get(jti) as
    | { user_id: string; token_version: number; expires_at: number; revoked_at: string | null }
    | undefined;
  if (!row) return false;
  if (row.revoked_at !== null) return false;
  if (row.user_id !== userId) return false;
  if (row.token_version !== tokenVersion) return false;
  if (row.expires_at <= Date.now()) return false;
  return true;
}

export function revokeSessionByJti(jti: string): void {
  const db = getDb();
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE jti = ? AND revoked_at IS NULL').run(
    new Date().toISOString(),
    jti
  );
}

export function revokeAllUserSessions(userId: string): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(
    now,
    userId
  );
  db.prepare('UPDATE users SET token_version = token_version + 1, updated_at = ? WHERE id = ?').run(
    now,
    userId
  );
}

// --- Brute-Force Lockout ---
const LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

export function getLoginLockoutRemainingSeconds(keys: string[]): number {
  const db = getDb();
  const now = Date.now();
  let maxUntil = 0;
  for (const key of keys) {
    const row = db
      .prepare('SELECT locked_until FROM login_attempts WHERE scope_key = ?')
      .get(key) as { locked_until: number } | undefined;
    if (row && row.locked_until > now) {
      maxUntil = Math.max(maxUntil, row.locked_until);
    }
  }
  return maxUntil > now ? Math.ceil((maxUntil - now) / 1000) : 0;
}

export function recordFailedLoginAttempt(keys: string[]): {
  locked: boolean;
  retryAfterSeconds: number;
} {
  const db = getDb();
  const now = Date.now();
  let maxLockedUntil = 0;

  for (const key of keys) {
    const row = db
      .prepare('SELECT count, first_attempt_at, locked_until FROM login_attempts WHERE scope_key = ?')
      .get(key) as { count: number; first_attempt_at: number; locked_until: number } | undefined;

    if (!row || now - row.first_attempt_at > LOCKOUT_WINDOW_MS) {
      db.prepare(
        'INSERT OR REPLACE INTO login_attempts (scope_key, count, first_attempt_at, locked_until) VALUES (?, 1, ?, 0)'
      ).run(key, now);
    } else {
      const nextCount = row.count + 1;
      const lockedUntil =
        nextCount >= MAX_FAILED_ATTEMPTS
          ? Math.max(row.locked_until, now + LOCKOUT_DURATION_MS)
          : row.locked_until;
      db.prepare(
        'UPDATE login_attempts SET count = ?, locked_until = ? WHERE scope_key = ?'
      ).run(nextCount, lockedUntil, key);
      if (lockedUntil > maxLockedUntil) maxLockedUntil = lockedUntil;
    }
  }

  return {
    locked: maxLockedUntil > now,
    retryAfterSeconds: maxLockedUntil > now ? Math.ceil((maxLockedUntil - now) / 1000) : 0,
  };
}

export function clearFailedLoginAttempts(keys: string[]): void {
  const db = getDb();
  const stmt = db.prepare('DELETE FROM login_attempts WHERE scope_key = ?');
  for (const key of keys) {
    stmt.run(key);
  }
}

// --- Workspace Persistent Storage ---
export function getWorkspaceMetaValue<T>(key: string, fallback: T): T {
  const db = getDb();
  const row = db
    .prepare('SELECT value_json FROM workspace_meta WHERE key = ?')
    .get(key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

export function setWorkspaceMetaValue(key: string, value: unknown): void {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO workspace_meta (key, value_json, updated_at) VALUES (?, ?, ?)'
  ).run(key, JSON.stringify(value), new Date().toISOString());
}

export function listMachines(includeDeleted = true): Machine[] {
  const db = getDb();
  const rows = (includeDeleted
    ? db.prepare('SELECT data_json FROM machines ORDER BY updated_at DESC').all()
    : db.prepare('SELECT data_json FROM machines WHERE is_deleted = 0 ORDER BY updated_at DESC').all()) as Array<{
    data_json: string;
  }>;
  return rows.map((r) => JSON.parse(r.data_json) as Machine);
}

export function findMachineById(id: string): Machine | null {
  const db = getDb();
  const row = db
    .prepare('SELECT data_json FROM machines WHERE id = ?')
    .get(id) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as Machine) : null;
}

export function findMachineByShareOrQr(params: { shareToken?: string; qrId?: string }): Machine | null {
  const all = listMachines(false);
  if (params.qrId) {
    return all.find((m) => m.id === params.qrId) || null;
  }
  if (params.shareToken) {
    return (
      all.find(
        (m) => m.publicShare?.token === params.shareToken || `pub_${m.id}` === params.shareToken
      ) || null
    );
  }
  return null;
}

export function upsertMachineRecord(machine: Machine): Machine {
  const db = getDb();
  const now = machine.updatedAt || new Date().toISOString();
  const next: Machine = { ...machine, updatedAt: now };
  db.prepare(
    'INSERT OR REPLACE INTO machines (id, is_deleted, updated_at, data_json) VALUES (?, ?, ?, ?)'
  ).run(next.id, next.isDeleted ? 1 : 0, now, JSON.stringify(next));
  return next;
}

export function deleteMachineRecord(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM machines WHERE id = ?').run(id);
}

export function listCustomers(): CustomerLead[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM customers ORDER BY created_at DESC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as CustomerLead);
}

export function upsertCustomerRecord(customer: CustomerLead): CustomerLead {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO customers (id, created_at, data_json) VALUES (?, ?, ?)'
  ).run(customer.id, customer.createdAt || new Date().toISOString(), JSON.stringify(customer));
  return customer;
}

export function deleteCustomerRecord(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
}

export function listReminders(): MaintenanceReminder[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM reminders ORDER BY due_date ASC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as MaintenanceReminder);
}

export function upsertReminderRecord(reminder: MaintenanceReminder): MaintenanceReminder {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO reminders (id, due_date, data_json) VALUES (?, ?, ?)'
  ).run(reminder.id, reminder.dueDate || '', JSON.stringify(reminder));
  return reminder;
}

export function deleteReminderRecord(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
}

export function listBaleSubscribersDb(): BaleSubscriber[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM bale_subscribers ORDER BY last_activity DESC')
    .all() as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as BaleSubscriber);
}

export function upsertBaleSubscriberDb(sub: BaleSubscriber): BaleSubscriber {
  const db = getDb();
  const lastActivity = sub.lastMessageAt || sub.startedAt || new Date().toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO bale_subscribers (id, chat_id, last_activity, data_json) VALUES (?, ?, ?, ?)'
  ).run(sub.id, sub.chatId, lastActivity, JSON.stringify(sub));
  return sub;
}

export function deleteBaleSubscriberDb(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM bale_subscribers WHERE id = ?').run(id);
}

export function listBaleMessagesDb(limit = 200): BaleIncomingMessage[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM bale_messages ORDER BY received_at DESC LIMIT ?')
    .all(limit) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as BaleIncomingMessage);
}

export function upsertBaleMessageDb(msg: BaleIncomingMessage): BaleIncomingMessage {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO bale_messages (id, received_at, data_json) VALUES (?, ?, ?)'
  ).run(msg.id, msg.receivedAt || new Date().toISOString(), JSON.stringify(msg));
  return msg;
}

export function deleteBaleMessageDb(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM bale_messages WHERE id = ?').run(id);
}

export function listBaleSendHistoryDb(limit = 200): BaleSendHistoryEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT data_json FROM bale_send_history ORDER BY pinned DESC, display_order ASC, sent_at DESC LIMIT ?'
    )
    .all(limit) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as BaleSendHistoryEntry);
}

export function upsertBaleSendHistoryDb(entry: BaleSendHistoryEntry): BaleSendHistoryEntry {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO bale_send_history (id, sent_at, display_order, pinned, data_json) VALUES (?, ?, ?, ?, ?)'
  ).run(
    entry.id,
    entry.sentAt || new Date().toISOString(),
    entry.displayOrder ?? 0,
    entry.pinned ? 1 : 0,
    JSON.stringify(entry)
  );
  return entry;
}

export function deleteBaleSendHistoryDb(id: string): void {
  const db = getDb();
  db.prepare('DELETE FROM bale_send_history WHERE id = ?').run(id);
}

export function listActivityLogsDb(limit = 150): ActivityLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT data_json FROM activity_logs ORDER BY timestamp DESC LIMIT ?')
    .all(limit) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as ActivityLogEntry);
}

export function insertActivityLogDb(entry: ActivityLogEntry): ActivityLogEntry {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO activity_logs (id, timestamp, data_json) VALUES (?, ?, ?)'
  ).run(entry.id, entry.timestamp || new Date().toISOString(), JSON.stringify(entry));
  return entry;
}

export function getPublicSettingsProjection(fullSettings: AppSettings, isAdmin: boolean): AppSettings {
  if (isAdmin) return fullSettings;
  // Strip private cloud integration IDs for non-admin users while keeping UI/display/company branding
  return {
    ...fullSettings,
    spreadsheetId: undefined,
    spreadsheetName: undefined,
    sheetTabName: undefined,
    driveRootFolderId: undefined,
    driveRootFolderName: undefined,
    autoBackupSchedule: 'off',
    lastBackupAt: undefined,
    userRole: 'viewer',
  };
}

export function replaceFullWorkspaceSnapshot(snapshot: {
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
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    if (Array.isArray(snapshot.fields)) {
      setWorkspaceMetaValue('fields', snapshot.fields);
    }
    if (Array.isArray(snapshot.presets)) {
      setWorkspaceMetaValue('presets', snapshot.presets);
    }
    if (Array.isArray(snapshot.statuses)) {
      setWorkspaceMetaValue('statuses', snapshot.statuses);
    }
    if (snapshot.settings) {
      setWorkspaceMetaValue('settings', snapshot.settings);
    }
    if (Array.isArray(snapshot.machines)) {
      db.prepare('DELETE FROM machines').run();
      const stmt = db.prepare(
        'INSERT INTO machines (id, is_deleted, updated_at, data_json) VALUES (?, ?, ?, ?)'
      );
      for (const m of snapshot.machines) {
        stmt.run(m.id, m.isDeleted ? 1 : 0, m.updatedAt || now, JSON.stringify(m));
      }
    }
    if (Array.isArray(snapshot.customers)) {
      db.prepare('DELETE FROM customers').run();
      const stmt = db.prepare(
        'INSERT INTO customers (id, created_at, data_json) VALUES (?, ?, ?)'
      );
      for (const c of snapshot.customers) {
        stmt.run(c.id, c.createdAt || now, JSON.stringify(c));
      }
    }
    if (Array.isArray(snapshot.reminders)) {
      db.prepare('DELETE FROM reminders').run();
      const stmt = db.prepare(
        'INSERT INTO reminders (id, due_date, data_json) VALUES (?, ?, ?)'
      );
      for (const r of snapshot.reminders) {
        stmt.run(r.id, r.dueDate || '', JSON.stringify(r));
      }
    }
    if (Array.isArray(snapshot.baleSubscribers)) {
      db.prepare('DELETE FROM bale_subscribers').run();
      const stmt = db.prepare(
        'INSERT INTO bale_subscribers (id, chat_id, last_activity, data_json) VALUES (?, ?, ?, ?)'
      );
      for (const s of snapshot.baleSubscribers) {
        stmt.run(s.id, s.chatId, s.lastMessageAt || s.startedAt || now, JSON.stringify(s));
      }
    }
    if (Array.isArray(snapshot.baleMessages)) {
      db.prepare('DELETE FROM bale_messages').run();
      const stmt = db.prepare(
        'INSERT INTO bale_messages (id, received_at, data_json) VALUES (?, ?, ?)'
      );
      for (const msg of snapshot.baleMessages.slice(0, 200)) {
        stmt.run(msg.id, msg.receivedAt || now, JSON.stringify(msg));
      }
    }
    if (Array.isArray(snapshot.baleSendHistory)) {
      db.prepare('DELETE FROM bale_send_history').run();
      const stmt = db.prepare(
        'INSERT INTO bale_send_history (id, sent_at, display_order, pinned, data_json) VALUES (?, ?, ?, ?, ?)'
      );
      for (const h of snapshot.baleSendHistory.slice(0, 200)) {
        stmt.run(h.id, h.sentAt || now, h.displayOrder ?? 0, h.pinned ? 1 : 0, JSON.stringify(h));
      }
    }
    if (Array.isArray(snapshot.activityLog)) {
      db.prepare('DELETE FROM activity_logs').run();
      const stmt = db.prepare(
        'INSERT INTO activity_logs (id, timestamp, data_json) VALUES (?, ?, ?)'
      );
      for (const a of snapshot.activityLog.slice(0, 150)) {
        stmt.run(a.id, a.timestamp || now, JSON.stringify(a));
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
