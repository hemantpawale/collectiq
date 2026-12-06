import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import {
  authenticate,
  AuthedRequest,
  JWT_EXPIRES_IN,
  JWT_SECRET,
  toSafeUser,
} from '../middleware/auth.ts';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

router.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password format' });
    return;
  }

  const user = mockDb.users.find(
    (u) => u.email.toLowerCase() === parsed.data.email.toLowerCase(),
  );
  if (!user || !bcrypt.compareSync(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  if (!user.active) {
    res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
    return;
  }

  user.lastLogin = new Date().toISOString();
  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      agencyId: user.agencyId ?? null,
      credAt: user.credentialsUpdatedAt ?? null,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );

  res.json({ token, user: toSafeUser(user) });
});

router.get('/me', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: toSafeUser(user) });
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
