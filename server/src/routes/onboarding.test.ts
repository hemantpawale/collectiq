import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { generateDefaultSubscriptionPlans } from '../data/seedGenerator.ts';
import { authenticate, JWT_SECRET, requireActiveSubscription } from '../middleware/auth.ts';
import onboardingRoutes from './onboarding.ts';

function signToken(payload: { sub: string; email: string; role: string; name: string; agencyId: string | null }) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Subscription Plan Selection & Tour Progress API', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', onboardingRoutes);
    app.get('/api/protected-check', authenticate, requireActiveSubscription, (_req, res) => {
      res.json({ ok: true });
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    mockDb.subscriptionPlans = generateDefaultSubscriptionPlans();
    mockDb.agencies = [
      {
        id: 'ag-test-1',
        agencyName: 'Test Recovery Agency',
        contactEmail: 'admin@testagency.local',
        contactPhone: '+919999999999',
        maxSeats: 5,
        status: 'active',
        subscriptionStatus: 'pending',
        planId: null,
        planName: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
    mockDb.agencySubscriptions = [];
    mockDb.userTourProgress = [];
    mockDb.users = [
      {
        id: 'usr-admin-1',
        agencyId: 'ag-test-1',
        name: 'Agency Admin Test',
        email: 'admin@testagency.local',
        passwordHash: 'hash',
        role: 'Agency Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'AA',
        active: true,
        lastLogin: new Date().toISOString(),
        hasCompletedOnboarding: false,
      },
      {
        id: 'usr-emp-1',
        agencyId: 'ag-test-1',
        name: 'Agent Test',
        email: 'agent@testagency.local',
        passwordHash: 'hash',
        role: 'Agent',
        status: 'Available',
        team: 'Desk 1',
        avatarInitials: 'AT',
        active: true,
        lastLogin: new Date().toISOString(),
        hasCompletedOnboarding: false,
      },
    ];
  });

  it('lists 4 active subscription plans including Growth (25 seats, recommended) and Pro (100 seats)', async () => {
    const res = await fetch(`${baseUrl}/api/plans`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { plans: Array<{ planName: string; maxEmployeeSeats: number; recommended?: boolean }> };
    expect(body.plans).toHaveLength(4);
    const growth = body.plans.find((p) => p.planName === 'Growth');
    expect(growth?.maxEmployeeSeats).toBe(25);
    expect(growth?.recommended).toBe(true);
    const pro = body.plans.find((p) => p.planName === 'Pro');
    expect(pro?.maxEmployeeSeats).toBe(100);
  });

  it('blocks protected API routes until subscription_status is active and rejects non-admin plan selection', async () => {
    const adminToken = signToken({
      sub: 'usr-admin-1',
      email: 'admin@testagency.local',
      role: 'Agency Admin',
      name: 'Agency Admin Test',
      agencyId: 'ag-test-1',
    });
    const agentToken = signToken({
      sub: 'usr-emp-1',
      email: 'agent@testagency.local',
      role: 'Agent',
      name: 'Agent Test',
      agencyId: 'ag-test-1',
    });

    const blockedRes = await fetch(`${baseUrl}/api/protected-check`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(blockedRes.status).toBe(403);

    const agentSelectRes = await fetch(`${baseUrl}/api/subscription/select`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${agentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'plan-starter', billingCycle: 'monthly' }),
    });
    expect(agentSelectRes.status).toBe(403);
  });

  it('allows Agency Admin to select a plan once, unblocks workspace, and rejects duplicate selection (409)', async () => {
    const adminToken = signToken({
      sub: 'usr-admin-1',
      email: 'admin@testagency.local',
      role: 'Agency Admin',
      name: 'Agency Admin Test',
      agencyId: 'ag-test-1',
    });

    const selectRes = await fetch(`${baseUrl}/api/subscription/select`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'plan-starter', billingCycle: 'monthly' }),
    });
    expect(selectRes.status).toBe(200);
    const selectBody = (await selectRes.json()) as {
      subscriptionStatus: string;
      planName: string;
      seatsTotal: number;
    };
    expect(selectBody.subscriptionStatus).toBe('active');
    expect(selectBody.planName).toBe('Starter');
    expect(selectBody.seatsTotal).toBe(5);

    const allowedRes = await fetch(`${baseUrl}/api/protected-check`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(allowedRes.status).toBe(200);

    // Second attempt must be rejected idempotently with 409
    const secondRes = await fetch(`${baseUrl}/api/subscription/select`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ planId: 'plan-growth', billingCycle: 'annual' }),
    });
    expect(secondRes.status).toBe(409);
  });

  it('persists per-user tour progress, toursDisabled flag, and resets cleanly', async () => {
    const adminToken = signToken({
      sub: 'usr-admin-1',
      email: 'admin@testagency.local',
      role: 'Agency Admin',
      name: 'Agency Admin Test',
      agencyId: 'ag-test-1',
    });

    const saveRes = await fetch(`${baseUrl}/api/tours/progress`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pageKey: 'dashboard',
        status: 'completed',
        lastStep: 5,
        toursDisabled: true,
      }),
    });
    expect(saveRes.status).toBe(200);

    const getRes = await fetch(`${baseUrl}/api/tours/progress`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const getBody = (await getRes.json()) as {
      toursDisabled: boolean;
      progress: Array<{ pageKey: string; status: string }>;
    };
    expect(getBody.toursDisabled).toBe(true);
    expect(getBody.progress.some((p) => p.pageKey === 'dashboard' && p.status === 'completed')).toBe(true);

    const resetRes = await fetch(`${baseUrl}/api/tours/reset`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { toursDisabled: boolean; progress: unknown[] };
    expect(resetBody.toursDisabled).toBe(false);
    expect(resetBody.progress).toHaveLength(0);
  });
});
