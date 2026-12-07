import crypto from 'crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase, scheduleSaveDatabase } from '../data/persistence.ts';
import {
  clearRefreshCookie,
  createAuthSession,
  hashOpaqueToken,
  parseCookieValue,
  REFRESH_COOKIE_NAME,
  revokeSessionById,
  revokeUserSessions,
  rotateAuthSession,
  SESSION_CONFIG,
  setRefreshCookie,
} from '../auth/sessionService.ts';
import {
  authenticate,
  AuthedRequest,
  isSuperAdminRole,
  sanitizeString,
  toSafeUser,
} from '../middleware/auth.ts';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  rememberMe: z.boolean().optional(),
});

function formatSessionMeta(session: {
  id: string;
  expiresAt: string;
  inactivityExpiresAt: string;
  lastActivityAt: string;
  rememberMe: boolean;
}) {
  return {
    id: session.id,
    expiresAt: session.expiresAt,
    inactivityExpiresAt: session.inactivityExpiresAt,
    lastActivityAt: session.lastActivityAt,
    rememberMe: session.rememberMe,
    warningBeforeSec: SESSION_CONFIG.warningBeforeSec,
    accessTokenTtlSec: SESSION_CONFIG.accessTokenTtlSec,
  };
}

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password format.' });
    return;
  }

  const emailLower = parsed.data.email.trim().toLowerCase();
  const user = mockDb.users.find((u) => u.email.toLowerCase() === emailLower);
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const passwordValid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!passwordValid) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (!user.active) {
    res.status(403).json({ error: 'Your account is inactive. Please contact your administrator.' });
    return;
  }

  user.lastLogin = new Date().toISOString();
  const { session, accessToken, refreshToken } = createAuthSession(user, {
    rememberMe: Boolean(parsed.data.rememberMe),
    userAgent: req.headers['user-agent'] || null,
    ipAddress: req.ip || null,
  });

  setRefreshCookie(res, refreshToken, session.expiresAt);
  scheduleSaveDatabase(150);

  res.json({
    token: accessToken,
    accessToken,
    refreshToken,
    expiresInSec: SESSION_CONFIG.accessTokenTtlSec,
    session: formatSessionMeta(session),
    user: toSafeUser(user),
  });
});

router.post('/refresh', (req, res) => {
  const cookieToken = parseCookieValue(req, REFRESH_COOKIE_NAME);
  const bodyToken =
    typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;
  const rawToken = cookieToken || bodyToken;
  if (!rawToken) {
    clearRefreshCookie(res);
    res.status(401).json({
      error: 'Your session has expired. Please sign in again.',
      code: 'REFRESH_MISSING',
    });
    return;
  }

  const extendActivity = req.body?.extendActivity !== false;
  const result = rotateAuthSession(rawToken, {
    extendActivity,
    userAgent: req.headers['user-agent'] || null,
    ipAddress: req.ip || null,
  });

  if (!result.ok) {
    clearRefreshCookie(res);
    res.status(result.status).json({ error: result.error, code: result.code });
    return;
  }

  setRefreshCookie(res, result.refreshToken, result.session.expiresAt);

  res.json({
    token: result.accessToken,
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    expiresInSec: SESSION_CONFIG.accessTokenTtlSec,
    session: formatSessionMeta(result.session),
    user: toSafeUser(result.user),
  });
});

router.post('/logout', (req, res) => {
  const cookieToken = parseCookieValue(req, REFRESH_COOKIE_NAME);
  const bodyToken =
    typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null;
  const rawToken = cookieToken || bodyToken;

  if (rawToken) {
    const hash = hashOpaqueToken(rawToken);
    const session = mockDb.sessions.find((s) => s.refreshTokenHash === hash);
    if (session) {
      revokeSessionById(session.id, 'logout');
    }
  }
  clearRefreshCookie(res);
  res.json({ ok: true });
});

router.post('/logout-all', authenticate, (req: AuthedRequest, res) => {
  if (!req.user?.sub) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const revoked = revokeUserSessions(req.user.sub, undefined, 'logout_all');
  clearRefreshCookie(res);
  res.json({ ok: true, revokedCount: revoked });
});

router.get('/me', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const session = req.user?.sid
    ? mockDb.sessions.find((s) => s.id === req.user!.sid)
    : null;
  res.json({
    user: toSafeUser(user),
    session: session ? formatSessionMeta(session) : null,
  });
});

router.get('/session', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const session = req.user?.sid
    ? mockDb.sessions.find((s) => s.id === req.user!.sid)
    : null;
  const activeSessionsCount = mockDb.sessions.filter(
    (s) => s.userId === user.id && !s.revokedAt && Date.parse(s.expiresAt) > Date.now(),
  ).length;
  res.json({
    user: toSafeUser(user),
    session: session ? formatSessionMeta(session) : null,
    activeSessionsCount,
  });
});

// Monitor active sessions (Super Admin sees all; users see own sessions)
router.get('/sessions', authenticate, (req: AuthedRequest, res) => {
  const isSuper = isSuperAdminRole(req.user?.role);
  const now = Date.now();
  const list = mockDb.sessions
    .filter((s) => !s.revokedAt && Date.parse(s.expiresAt) > now)
    .filter((s) => (isSuper ? true : s.userId === req.user?.sub))
    .map((s) => {
      const u = mockDb.users.find((usr) => usr.id === s.userId);
      return {
        ...formatSessionMeta(s),
        userId: s.userId,
        userName: u?.name || 'Unknown',
        userEmail: u?.email || '',
        role: s.role,
        agencyId: s.agencyId,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        isCurrent: s.id === req.user?.sid,
      };
    });
  res.json({ sessions: list });
});

router.delete('/sessions/:id', authenticate, (req: AuthedRequest, res) => {
  const target = mockDb.sessions.find((s) => s.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  if (!isSuperAdminRole(req.user?.role) && target.userId !== req.user?.sub) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  revokeSessionById(target.id, 'admin_revoked');
  res.json({ revoked: true, sessionId: target.id });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z.string().min(8).max(100),
});

router.post('/change-password', authenticate, async (req: AuthedRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const matches = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
  if (!matches) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  const now = new Date().toISOString();
  user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
  user.credentialsUpdatedAt = now;
  user.updatedAt = now;
  revokeUserSessions(user.id, req.user?.sid, 'password_changed');
  saveDatabase();

  res.json({ ok: true, message: 'Password updated successfully.' });
});

router.post('/forgot-password', (req, res) => {
  const email = sanitizeString(req.body?.email).toLowerCase();
  if (!email) {
    res.status(400).json({ error: 'Email is required.' });
    return;
  }
  const user = mockDb.users.find((u) => u.email.toLowerCase() === email && u.active);
  let resetTokenPreview: string | undefined;
  if (user) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    mockDb.passwordResetTokens.push({
      id: `rst-${now}`,
      userId: user.id,
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
      usedAt: null,
      createdAt: new Date(now).toISOString(),
    });
    scheduleSaveDatabase(100);
    if (process.env.NODE_ENV !== 'production') {
      resetTokenPreview = rawToken;
    }
  }

  res.json({
    ok: true,
    message: 'If an active account exists for this email, a reset link/token has been issued.',
    ...(resetTokenPreview ? { devResetToken: resetTokenPreview } : {}),
  });
});

router.post('/reset-password', async (req, res) => {
  const schema = z.object({
    token: z.string().min(12),
    newPassword: z.string().min(8).max(100),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid reset token and new password (min 8 chars) are required.' });
    return;
  }

  const hash = hashOpaqueToken(parsed.data.token.trim());
  const record = mockDb.passwordResetTokens.find(
    (t) => t.tokenHash === hash && !t.usedAt && Date.parse(t.expiresAt) > Date.now(),
  );
  if (!record) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }

  const user = mockDb.users.find((u) => u.id === record.userId && u.active);
  if (!user) {
    res.status(404).json({ error: 'Account not found or inactive.' });
    return;
  }

  const now = new Date().toISOString();
  record.usedAt = now;
  user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
  user.credentialsUpdatedAt = now;
  user.updatedAt = now;
  revokeUserSessions(user.id, undefined, 'password_reset');
  saveDatabase();

  res.json({ ok: true, message: 'Password reset successful. You can now sign in.' });
});

const statusSchema = z.object({
  status: z.enum(['Available', 'Break', 'Offline']),
});

router.patch('/status', authenticate, (req: AuthedRequest, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status value' });
    return;
  }
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.status = parsed.data.status;
  saveDatabase();
  res.json({ user: toSafeUser(user) });
});

const appearanceSchema = z.object({
  appearance: z.enum(['light', 'dark', 'system']),
});

router.patch('/theme', authenticate, (req: AuthedRequest, res) => {
  const parsed = appearanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid appearance mode' });
    return;
  }
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.appearance = parsed.data.appearance;
  saveDatabase();
  res.json({ user: toSafeUser(user) });
});

router.patch('/onboarding-complete', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  user.hasCompletedOnboarding = true;
  saveDatabase();
  res.json({ user: toSafeUser(user) });
});

router.get('/my-plan', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user || !user.agencyId) {
    res.json({ plan: null });
    return;
  }
  const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === user.agencyId);
  if (!sub) {
    res.json({ plan: null });
    return;
  }
  const plan = mockDb.subscriptionPlans.find((p) => p.id === sub.planId);
  const usedSeats = mockDb.users.filter((u) => u.agencyId === user.agencyId && u.active).length;
  const endMs = new Date(sub.endDate).getTime();
  const daysRemaining = Number.isFinite(endMs)
    ? Math.max(0, Math.ceil((endMs - Date.now()) / 86400000))
    : 0;
  res.json({
    plan: {
      planId: sub.planId,
      planName: plan?.planName || sub.planId,
      billingCycle: sub.billingCycle,
      maxEmployeeSeats: sub.customMaxSeats,
      usedSeats,
      includedCallingDids: plan?.includedCallingDids ?? 0,
      includedVoiceCredits: sub.creditsAllocated,
      creditsUsed: sub.creditsUsed,
      endDate: sub.endDate,
      daysRemaining,
      subscriptionStatus: sub.subscriptionStatus,
      featuresJson: plan?.featuresJson ?? [],
    },
  });
});

export default router;
