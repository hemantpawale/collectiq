import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { scheduleSaveDatabase } from '../data/persistence.ts';
import {
  authenticate,
  AuthedRequest,
  isAgencyAdminRole,
  requireRole,
  resolveAgencySubscriptionStatus,
  sanitizeString,
} from '../middleware/auth.ts';
import { AgencySubscription, SubscriptionPlan } from '../types.ts';

const router = Router();

const selectPlanSchema = z.object({
  planId: z.string().min(1),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  razorpayPaymentId: z.string().optional(),
  razorpayOrderId: z.string().optional(),
  razorpaySignature: z.string().optional(),
});

const tourProgressSchema = z.object({
  pageKey: z.string().min(1).max(80),
  status: z.enum(['completed', 'skipped', 'pending']),
  lastStep: z.number().int().min(0).max(50).optional(),
  toursDisabled: z.boolean().optional(),
});

function isRazorpayConfigured(): boolean {
  return (
    process.env.RAZORPAY_ENABLED === 'true' &&
    Boolean(process.env.RAZORPAY_KEY_ID) &&
    Boolean(process.env.RAZORPAY_KEY_SECRET)
  );
}

function formatPlanResponse(plan: SubscriptionPlan) {
  const annualPrice =
    typeof plan.annualPrice === 'number'
      ? plan.annualPrice
      : Math.round(plan.monthlyPrice * 12 * 0.8);
  return {
    ...plan,
    annualPrice,
  };
}

function buildSubscriptionSummary(agencyId: string) {
  const agency = mockDb.agencies.find((a) => a.id === agencyId);
  const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === agencyId);
  const plan = sub
    ? mockDb.subscriptionPlans.find((p) => p.id === sub.planId)
    : agency?.planId
      ? mockDb.subscriptionPlans.find((p) => p.id === agency.planId)
      : null;

  const subscriptionStatus = resolveAgencySubscriptionStatus(agencyId);
  const seatsUsed = mockDb.users.filter(
    (u) => u.agencyId === agencyId && u.active,
  ).length;

  if (!sub || subscriptionStatus === 'pending') {
    return {
      subscriptionStatus,
      planId: null,
      planName: null,
      seatsTotal: agency?.seatsTotal ?? agency?.maxSeats ?? 0,
      seatsUsed,
      planStartDate: null,
      renewalDate: null,
      plan: null,
    };
  }

  const daysRemaining = Math.max(
    0,
    Math.ceil((new Date(sub.endDate).getTime() - Date.now()) / 86400000),
  );

  return {
    subscriptionStatus,
    planId: sub.planId,
    planName: plan?.planName || agency?.planName || 'Active Plan',
    billingCycle: sub.billingCycle,
    seatsTotal: sub.customMaxSeats,
    seatsUsed,
    planStartDate: sub.startDate,
    renewalDate: sub.endDate,
    plan: {
      id: sub.id,
      agencyId: sub.agencyId,
      planId: sub.planId,
      planName: plan?.planName || agency?.planName || 'Custom Plan',
      billingCycle: sub.billingCycle,
      maxEmployeeSeats: sub.customMaxSeats,
      usedSeats: seatsUsed,
      includedCallingDids: plan?.includedCallingDids || 0,
      includedVoiceCredits: sub.creditsAllocated,
      creditsUsed: sub.creditsUsed,
      endDate: sub.endDate,
      daysRemaining,
      subscriptionStatus: sub.subscriptionStatus,
      featuresJson: plan?.featuresJson || [],
    },
  };
}

// GET /api/plans — Publicly or authenticated readable plan catalog
router.get('/plans', (_req, res) => {
  const activePlans = mockDb.subscriptionPlans
    .filter((p) => p.status === 'active')
    .map(formatPlanResponse);

  res.json({
    plans: activePlans,
    razorpayEnabled: isRazorpayConfigured(),
    razorpayKeyId: isRazorpayConfigured() ? process.env.RAZORPAY_KEY_ID : null,
  });
});

// GET /api/subscription/status — Current agency subscription status & summary
router.get('/subscription/status', authenticate, (req: AuthedRequest, res) => {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role === 'Super Admin' || !req.user.agencyId) {
    res.json({
      subscriptionStatus: 'active',
      planId: null,
      planName: 'Platform Super Admin',
      seatsTotal: 999,
      seatsUsed: 1,
      planStartDate: null,
      renewalDate: null,
      plan: null,
    });
    return;
  }
  res.json(buildSubscriptionSummary(req.user.agencyId));
});

// POST /api/subscription/razorpay-order — Optional Razorpay TEST mode order creation
router.post(
  '/subscription/razorpay-order',
  authenticate,
  requireRole('Agency Admin', 'Admin'),
  async (req: AuthedRequest, res) => {
    const parsed = selectPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan payload' });
      return;
    }
    if (!isRazorpayConfigured()) {
      res.json({ demoMode: true, orderId: null });
      return;
    }
    const plan = mockDb.subscriptionPlans.find(
      (p) => p.id === parsed.data.planId && p.status === 'active',
    );
    if (!plan || plan.isCustom) {
      res.status(400).json({ error: 'Invalid or custom plan selected' });
      return;
    }
    const amountInr =
      parsed.data.billingCycle === 'annual'
        ? plan.annualPrice ?? Math.round(plan.monthlyPrice * 12 * 0.8)
        : plan.monthlyPrice;

    try {
      const auth = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
      ).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountInr * 100,
          currency: 'INR',
          receipt: `solvance_${req.user?.agencyId || 'ag'}_${Date.now()}`,
        }),
      });
      if (!rzpRes.ok) {
        const text = await rzpRes.text();
        res.status(502).json({ error: `Razorpay order creation failed: ${text}` });
        return;
      }
      const order = (await rzpRes.json()) as { id: string; amount: number; currency: string };
      res.json({
        demoMode: false,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: process.env.RAZORPAY_KEY_ID,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Razorpay request failed',
      });
    }
  },
);

// POST /api/subscription/select — One-time subscription plan selection (Agency Admin only, idempotent)
router.post(
  '/subscription/select',
  authenticate,
  (req: AuthedRequest, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!isAgencyAdminRole(req.user.role)) {
      res.status(403).json({ error: 'Only an Agency Admin can select the workspace subscription plan.' });
      return;
    }
    if (!req.user.agencyId) {
      res.status(400).json({ error: 'No agency associated with this account.' });
      return;
    }

    const parsed = selectPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan selection payload.' });
      return;
    }

    const agency = mockDb.agencies.find((a) => a.id === req.user!.agencyId);
    if (!agency) {
      res.status(404).json({ error: 'Agency not found.' });
      return;
    }

    // Idempotency / one-time guard: reject if agency already has an active subscription
    const currentStatus = resolveAgencySubscriptionStatus(agency.id);
    if (currentStatus === 'active') {
      res.status(409).json({
        error: 'A subscription plan is already active for this agency. Upgrade or downgrade from Settings.',
        code: 'PLAN_ALREADY_SELECTED',
      });
      return;
    }

    const plan = mockDb.subscriptionPlans.find(
      (p) => p.id === parsed.data.planId && p.status === 'active',
    );
    if (!plan) {
      res.status(404).json({ error: 'Selected subscription plan not found.' });
      return;
    }
    if (plan.isCustom) {
      res.status(400).json({ error: 'Please contact sales to activate the Enterprise plan.' });
      return;
    }

    // Payment verification when Razorpay TEST/LIVE mode is enabled
    if (isRazorpayConfigured()) {
      const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = parsed.data;
      if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        res.status(402).json({ error: 'Payment confirmation is required to activate this plan.' });
        return;
      }
      const expected = crypto
        .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
      if (expected !== razorpaySignature) {
        res.status(400).json({ error: 'Invalid Razorpay payment signature.' });
        return;
      }
    }
    // TODO: When RAZORPAY_ENABLED=true is configured in production, payment is verified above.
    // Otherwise demo mode activates the selected plan immediately.

    const now = new Date();
    const nowIso = now.toISOString();
    const startDate = nowIso.slice(0, 10);
    const days = parsed.data.billingCycle === 'annual' ? 365 : 30;
    const endDate = new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10);
    const price =
      parsed.data.billingCycle === 'annual'
        ? plan.annualPrice ?? Math.round(plan.monthlyPrice * 12 * 0.8)
        : plan.monthlyPrice;
    const seatsUsed = mockDb.users.filter((u) => u.agencyId === agency.id && u.active).length;

    agency.planId = plan.id;
    agency.planName = plan.planName;
    agency.planStartDate = startDate;
    agency.renewalDate = endDate;
    agency.seatsTotal = plan.maxEmployeeSeats;
    agency.seatsUsed = seatsUsed;
    agency.maxSeats = plan.maxEmployeeSeats;
    agency.subscriptionStatus = 'active';
    agency.updatedAt = nowIso;

    const existingIdx = mockDb.agencySubscriptions.findIndex((s) => s.agencyId === agency.id);
    const subRecord: AgencySubscription = {
      id: existingIdx >= 0 ? mockDb.agencySubscriptions[existingIdx].id : `sub-${Date.now()}`,
      agencyId: agency.id,
      planId: plan.id,
      billingCycle: parsed.data.billingCycle,
      customPrice: price,
      customMaxSeats: plan.maxEmployeeSeats,
      startDate,
      endDate,
      creditsAllocated: plan.includedVoiceCredits,
      creditsUsed: existingIdx >= 0 ? mockDb.agencySubscriptions[existingIdx].creditsUsed : 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: req.user.sub,
      createdAt: existingIdx >= 0 ? mockDb.agencySubscriptions[existingIdx].createdAt : nowIso,
      updatedAt: nowIso,
    };

    if (existingIdx >= 0) {
      mockDb.agencySubscriptions[existingIdx] = subRecord;
    } else {
      mockDb.agencySubscriptions.push(subRecord);
    }

    scheduleSaveDatabase(50);

    res.status(200).json({
      message: `${plan.planName} plan activated successfully.`,
      agency,
      ...buildSubscriptionSummary(agency.id),
    });
  },
);

// GET /api/tours/progress — Per-user tour progress & toursDisabled preference
router.get('/tours/progress', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  const progress = mockDb.userTourProgress.filter((p) => p.userId === user.id);
  res.json({
    toursDisabled: Boolean(user.toursDisabled),
    hasCompletedOnboarding: Boolean(user.hasCompletedOnboarding),
    progress,
  });
});

// POST /api/tours/progress — Save per-page tour progress or global toursDisabled flag
router.post('/tours/progress', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }

  const parsed = tourProgressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid tour progress payload.' });
    return;
  }

  const cleanPageKey = sanitizeString(parsed.data.pageKey);
  const now = new Date().toISOString();

  if (typeof parsed.data.toursDisabled === 'boolean') {
    user.toursDisabled = parsed.data.toursDisabled;
    if (parsed.data.toursDisabled) {
      user.hasCompletedOnboarding = true;
    }
    user.updatedAt = now;
  }

  if (cleanPageKey === 'dashboard' && parsed.data.status !== 'pending') {
    user.hasCompletedOnboarding = true;
    user.updatedAt = now;
  }

  const existing = mockDb.userTourProgress.find(
    (p) => p.userId === user.id && p.pageKey === cleanPageKey,
  );
  if (existing) {
    existing.status = parsed.data.status;
    if (typeof parsed.data.lastStep === 'number') {
      existing.lastStep = parsed.data.lastStep;
    }
    existing.updatedAt = now;
  } else {
    mockDb.userTourProgress.push({
      id: `tour-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      pageKey: cleanPageKey,
      status: parsed.data.status,
      lastStep: parsed.data.lastStep ?? 0,
      updatedAt: now,
    });
  }

  scheduleSaveDatabase(50);

  res.json({
    toursDisabled: Boolean(user.toursDisabled),
    hasCompletedOnboarding: Boolean(user.hasCompletedOnboarding),
    progress: mockDb.userTourProgress.filter((p) => p.userId === user.id),
  });
});

// POST /api/tours/reset — Reset all tours for current user
router.post('/tours/reset', authenticate, (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(401).json({ error: 'User not found' });
    return;
  }
  mockDb.userTourProgress = mockDb.userTourProgress.filter((p) => p.userId !== user.id);
  user.toursDisabled = false;
  user.hasCompletedOnboarding = false;
  user.updatedAt = new Date().toISOString();
  scheduleSaveDatabase(50);

  res.json({
    toursDisabled: false,
    hasCompletedOnboarding: false,
    progress: [],
  });
});

export default router;
