import crypto from 'crypto';
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { mockDb } from '../data/mockDb.ts';
import { scheduleSaveDatabase } from '../data/persistence.ts';
import { AuthSession, User } from '../types.ts';

export const JWT_SECRET =
  process.env.JWT_SECRET || 'collectiq-dev-secret-change-in-prod';

export const SESSION_CONFIG = {
  accessTokenTtlSec: Number(process.env.ACCESS_TOKEN_TTL_SEC || 15 * 60), // 15 minutes
  refreshTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS || 7), // 7 days
  rememberMeTtlDays: Number(process.env.REMEMBER_ME_TTL_DAYS || 30), // 30 days
  inactivityMinutes: Number(process.env.SESSION_INACTIVITY_MINUTES || 60), // 60 minutes
  superAdminInactivityMinutes: Number(process.env.SUPER_ADMIN_INACTIVITY_MINUTES || 30),
  superAdminMaxDays: Number(process.env.SUPER_ADMIN_MAX_DAYS || 1),
  warningBeforeSec: Number(process.env.SESSION_WARNING_BEFORE_SEC || 5 * 60), // 5 minutes
  refreshGraceMs: 10_000, // 10s multi-tab concurrency grace window
};

export const REFRESH_COOKIE_NAME = 'solvance_rt';

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function cleanupExpiredSessions(): void {
  const now = Date.now();
  const cutoff = now - 24 * 60 * 60 * 1000;
  mockDb.sessions = mockDb.sessions.filter((s) => {
    const expMs = Date.parse(s.expiresAt);
    if (s.revokedAt && Date.parse(s.revokedAt) < cutoff) return false;
    if (Number.isFinite(expMs) && expMs < cutoff) return false;
    return true;
  });
}

export function signAccessToken(user: User, sessionId: string): string {
  return jwt.sign(
    {
      sub: user.id,
      sid: sessionId,
      email: user.email,
      role: user.role,
      name: user.name,
      agencyId: user.agencyId ?? null,
      credAt: user.credentialsUpdatedAt ?? null,
    },
    JWT_SECRET,
    { expiresIn: SESSION_CONFIG.accessTokenTtlSec },
  );
}

function getInactivityMs(user: User): number {
  const mins =
    user.role === 'Super Admin'
      ? SESSION_CONFIG.superAdminInactivityMinutes
      : SESSION_CONFIG.inactivityMinutes;
  return mins * 60 * 1000;
}

function getAbsoluteTtlMs(user: User, rememberMe: boolean): number {
  if (user.role === 'Super Admin') {
    const days = rememberMe
      ? Math.min(SESSION_CONFIG.superAdminMaxDays, SESSION_CONFIG.rememberMeTtlDays)
      : SESSION_CONFIG.superAdminMaxDays;
    return days * 24 * 60 * 60 * 1000;
  }
  const days = rememberMe
    ? SESSION_CONFIG.rememberMeTtlDays
    : SESSION_CONFIG.refreshTtlDays;
  return days * 24 * 60 * 60 * 1000;
}

export function createAuthSession(
  user: User,
  opts: {
    rememberMe?: boolean;
    userAgent?: string | null;
    ipAddress?: string | null;
  } = {},
): { session: AuthSession; accessToken: string; refreshToken: string } {
  cleanupExpiredSessions();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const rememberMe = Boolean(opts.rememberMe);
  const refreshToken = generateOpaqueToken();
  const absMs = getAbsoluteTtlMs(user, rememberMe);
  const inactMs = getInactivityMs(user);

  const session: AuthSession = {
    id: `sess-${now}-${crypto.randomBytes(6).toString('hex')}`,
    userId: user.id,
    agencyId: user.agencyId ?? null,
    role: user.role,
    refreshTokenHash: hashOpaqueToken(refreshToken),
    previousRefreshTokenHash: null,
    previousTokenGraceUntil: null,
    rememberMe,
    userAgent: opts.userAgent || null,
    ipAddress: opts.ipAddress || null,
    createdAt: nowIso,
    lastActivityAt: nowIso,
    expiresAt: new Date(now + absMs).toISOString(),
    inactivityExpiresAt: new Date(now + inactMs).toISOString(),
    revokedAt: null,
    revokeReason: null,
  };

  mockDb.sessions.push(session);
  scheduleSaveDatabase(150);

  const accessToken = signAccessToken(user, session.id);
  return { session, accessToken, refreshToken };
}

export function touchSessionActivity(session: AuthSession, user: User): void {
  const now = Date.now();
  session.lastActivityAt = new Date(now).toISOString();
  session.inactivityExpiresAt = new Date(now + getInactivityMs(user)).toISOString();
}

export type RefreshResult =
  | {
      ok: true;
      session: AuthSession;
      user: User;
      accessToken: string;
      refreshToken: string;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

export function rotateAuthSession(
  rawRefreshToken: string,
  opts: { extendActivity?: boolean; userAgent?: string | null; ipAddress?: string | null } = {},
): RefreshResult {
  if (!rawRefreshToken || rawRefreshToken.length < 16) {
    return { ok: false, status: 401, code: 'REFRESH_MISSING', error: 'Refresh token missing' };
  }

  const hash = hashOpaqueToken(rawRefreshToken);
  const now = Date.now();

  let session = mockDb.sessions.find((s) => s.refreshTokenHash === hash);
  let matchedViaGrace = false;

  if (!session) {
    const reused = mockDb.sessions.find((s) => s.previousRefreshTokenHash === hash);
    if (reused) {
      const graceUntil = reused.previousTokenGraceUntil
        ? Date.parse(reused.previousTokenGraceUntil)
        : 0;
      if (Number.isFinite(graceUntil) && now <= graceUntil && !reused.revokedAt) {
        session = reused;
        matchedViaGrace = true;
      } else {
        // Refresh token reuse outside grace window -> revoke session immediately
        reused.revokedAt = new Date(now).toISOString();
        reused.revokeReason = 'refresh_token_reuse_detected';
        scheduleSaveDatabase(50);
        return {
          ok: false,
          status: 401,
          code: 'TOKEN_REUSE_DETECTED',
          error: 'Session invalidated for security. Please sign in again.',
        };
      }
    }
  }

  if (!session) {
    return { ok: false, status: 401, code: 'SESSION_NOT_FOUND', error: 'Session expired. Please sign in again.' };
  }

  if (session.revokedAt) {
    return { ok: false, status: 401, code: 'SESSION_REVOKED', error: 'Your session was revoked. Please sign in again.' };
  }

  if (Date.parse(session.expiresAt) <= now || Date.parse(session.inactivityExpiresAt) <= now) {
    session.revokedAt = new Date(now).toISOString();
    session.revokeReason = 'expired';
    scheduleSaveDatabase(50);
    return { ok: false, status: 401, code: 'SESSION_EXPIRED', error: 'Your session has expired. Please sign in again.' };
  }

  const user = mockDb.users.find((u) => u.id === session!.userId);
  if (!user || !user.active) {
    session.revokedAt = new Date(now).toISOString();
    session.revokeReason = 'user_inactive';
    scheduleSaveDatabase(50);
    return { ok: false, status: 401, code: 'ACCOUNT_INACTIVE', error: 'Your account is inactive. Please contact your administrator.' };
  }

  // Rotate refresh token (skip rotation if hit within multi-tab 10s grace window)
  let nextRefreshToken = rawRefreshToken;
  if (!matchedViaGrace) {
    nextRefreshToken = generateOpaqueToken();
    session.previousRefreshTokenHash = session.refreshTokenHash;
    session.previousTokenGraceUntil = new Date(now + SESSION_CONFIG.refreshGraceMs).toISOString();
    session.refreshTokenHash = hashOpaqueToken(nextRefreshToken);
  }

  if (opts.extendActivity !== false) {
    touchSessionActivity(session, user);
  }
  if (opts.userAgent) session.userAgent = opts.userAgent;
  if (opts.ipAddress) session.ipAddress = opts.ipAddress;

  scheduleSaveDatabase(150);
  const accessToken = signAccessToken(user, session.id);

  return {
    ok: true,
    session,
    user,
    accessToken,
    refreshToken: nextRefreshToken,
  };
}

export function revokeSessionById(sessionId: string, reason = 'logout'): boolean {
  const s = mockDb.sessions.find((x) => x.id === sessionId);
  if (!s) return false;
  s.revokedAt = new Date().toISOString();
  s.revokeReason = reason;
  scheduleSaveDatabase(50);
  return true;
}

export function revokeUserSessions(userId: string, exceptSessionId?: string, reason = 'logout_all'): number {
  let count = 0;
  const nowIso = new Date().toISOString();
  for (const s of mockDb.sessions) {
    if (s.userId === userId && !s.revokedAt && s.id !== exceptSessionId) {
      s.revokedAt = nowIso;
      s.revokeReason = reason;
      count += 1;
    }
  }
  if (count > 0) scheduleSaveDatabase(50);
  return count;
}

export function parseCookieValue(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setRefreshCookie(res: Response, refreshToken: string, expiresAtIso: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAgeMs = Math.max(0, Date.parse(expiresAtIso) - Date.now());
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: maxAgeMs,
  });
}

export function clearRefreshCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
  });
}
