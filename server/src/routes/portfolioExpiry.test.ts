import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET, authenticate, requireActiveSubscription } from '../middleware/auth.ts';
import { computePortfolioExpiryState } from '../services/allocationPolicy.ts';
import { runDailyExpirySync, runExpiryReminders } from '../services/expiryScheduler.ts';
import allocationsApiRoutes from './allocationsApi.ts';
import { createPortfolioRouter } from './portfolios.ts';

function signToken(payload: {
  sub: string;
  email: string;
  role: string;
  name: string;
  agencyId: string | null;
}) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

function addDaysIst(days: number): string {
  return new Date(Date.now() + 330 * 60 * 1000 + days * 86400_000).toISOString().slice(0, 10);
}

describe('Portfolio Data Expiry, IST Boundary, RBAC, Extension & Idempotent Scheduler', () => {
  let server: http.Server;
  let io: SocketIOServer;
  let baseUrl = '';

  const now = new Date();
  const curMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 10))
    .toISOString()
    .slice(0, 10);
  const oldEightMonthsDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 7, 10))
    .toISOString()
    .slice(0, 10);

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    server = http.createServer(app);
    io = new SocketIOServer(server);
    app.use('/api', allocationsApiRoutes);
    app.use('/api/portfolios', authenticate, requireActiveSubscription, createPortfolioRouter(io));
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    io.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    mockDb.agencies = [
      {
        id: 'ag-a',
        agencyName: 'Alpha Agency',
        contactEmail: 'alpha@demo.com',
        contactPhone: '+919000000001',
        maxSeats: 10,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: 'ag-b',
        agencyName: 'Beta Agency',
        contactEmail: 'beta@demo.com',
        contactPhone: '+919000000002',
        maxSeats: 10,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ];
    mockDb.users = [
      {
        id: 'u-sa',
        agencyId: null,
        name: 'Super Admin',
        email: 'sa@demo.com',
        passwordHash: 'x',
        role: 'Super Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'SA',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-admin',
        agencyId: null,
        name: 'Company Admin',
        email: 'admin@demo.com',
        passwordHash: 'x',
        role: 'Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'CA',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-ag-a',
        agencyId: 'ag-a',
        name: 'Alpha Admin',
        email: 'aga@demo.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'AA',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-emp-a',
        agencyId: 'ag-a',
        name: 'Alpha Emp',
        email: 'empa@demo.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'AE',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-ag-b',
        agencyId: 'ag-b',
        name: 'Beta Admin',
        email: 'agb@demo.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'BA',
        active: true,
        lastLogin: '',
      },
    ];

    const activeExp = addDaysIst(15);
    const expiredExp = addDaysIst(-3);

    mockDb.portfolios = [
      {
        id: 'pf-active',
        agencyId: 'ag-a',
        name: 'Active Portfolio',
        code: 'PF-ACT',
        clientName: 'HDFC',
        productType: 'Personal Loan',
        bucket: '0-30',
        minOverdueAmount: 0,
        maxOverdueAmount: 1000000,
        minLoanAmount: 0,
        maxLoanAmount: 5000000,
        allocationFrom: curMonthDate,
        allocationTo: activeExp,
        status: 'Active',
        expiryDate: activeExp,
        originalExpiryDate: activeExp,
        expiryExtendedCount: 0,
        createdBy: 'u-ag-a',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: 'pf-expired',
        agencyId: 'ag-a',
        name: 'Expired Portfolio',
        code: 'PF-EXP',
        clientName: 'ICICI',
        productType: 'Credit Card',
        bucket: '31-60',
        minOverdueAmount: 0,
        maxOverdueAmount: 1000000,
        minLoanAmount: 0,
        maxLoanAmount: 5000000,
        allocationFrom: oldEightMonthsDate,
        allocationTo: curMonthDate,
        status: 'EXPIRED',
        expiryDate: expiredExp,
        originalExpiryDate: expiredExp,
        expiryExtendedCount: 0,
        createdBy: 'u-ag-a',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ];

    mockDb.accounts = [
      {
        id: 'acc-act-1',
        agencyId: 'ag-a',
        portfolioId: 'pf-active',
        accountNumber: 'ACT-001',
        customerName: 'Active Borrower',
        crNumber: 'CR-1',
        phone: '+919800000001',
        altPhone: '',
        email: '',
        address: 'Pune',
        city: 'Pune',
        state: 'MH',
        source: 'Upload',
        campaign: 'Active Portfolio',
        group: 'Std',
        bucket: '0-30',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: 'u-emp-a',
        agentName: 'Alpha Emp',
        principalAmount: 100000,
        overdueAmount: 25000,
        ptpAmount: 0,
        dpd: 20,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        allocationDate: curMonthDate,
        allocationFrom: curMonthDate,
        allocationTo: curMonthDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
      {
        id: 'acc-exp-cur',
        agencyId: 'ag-a',
        portfolioId: 'pf-expired',
        accountNumber: 'EXP-CUR',
        customerName: 'Expired Recent Borrower',
        crNumber: 'CR-2',
        phone: '+919800000002',
        altPhone: '',
        email: '',
        address: 'Mumbai',
        city: 'Mumbai',
        state: 'MH',
        source: 'Upload',
        campaign: 'Expired Portfolio',
        group: 'Std',
        bucket: '31-60',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: 'u-emp-a',
        agentName: 'Alpha Emp',
        principalAmount: 120000,
        overdueAmount: 30000,
        ptpAmount: 0,
        dpd: 45,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        allocationDate: curMonthDate,
        allocationFrom: curMonthDate,
        allocationTo: curMonthDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
      {
        id: 'acc-exp-old',
        agencyId: 'ag-a',
        portfolioId: 'pf-expired',
        accountNumber: 'EXP-OLD',
        customerName: 'Expired Old Borrower',
        crNumber: 'CR-3',
        phone: '+919800000003',
        altPhone: '',
        email: '',
        address: 'Delhi',
        city: 'Delhi',
        state: 'DL',
        source: 'Upload',
        campaign: 'Expired Portfolio',
        group: 'Std',
        bucket: '90+',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: 'u-emp-a',
        agentName: 'Alpha Emp',
        principalAmount: 140000,
        overdueAmount: 40000,
        ptpAmount: 0,
        dpd: 95,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '6M+',
        allocationDate: oldEightMonthsDate,
        allocationFrom: oldEightMonthsDate,
        allocationTo: oldEightMonthsDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
    ];

    mockDb.allocationFeedback = [];
    mockDb.allocationWindows = [];
    mockDb.dataRequests = [];
    mockDb.dataGrants = [];
    mockDb.portfolioExpiryHistory = [];
    mockDb.notifications = [];
    mockDb.auditLogs = [];
    mockDb.allocationPermissions = {
      maxMonthsAgency: 6,
      maxExpiryDays: 90,
      maskSensitiveForEmployee: true,
      maskSensitiveForAgency: false,
      employeeExportEnabled: false,
      adminEditDeleteEnabled: true,
      updatedAt: now.toISOString(),
      updatedBy: 'u-sa',
    };
  });

  const tokSA = () => signToken({ sub: 'u-sa', email: 'sa@demo.com', role: 'Super Admin', name: 'Super Admin', agencyId: null });
  const tokAdmin = () => signToken({ sub: 'u-admin', email: 'admin@demo.com', role: 'Admin', name: 'Company Admin', agencyId: null });
  const tokAgA = () => signToken({ sub: 'u-ag-a', email: 'aga@demo.com', role: 'Agency Admin', name: 'Alpha Admin', agencyId: 'ag-a' });
  const tokEmpA = () => signToken({ sub: 'u-emp-a', email: 'empa@demo.com', role: 'Employee', name: 'Alpha Emp', agencyId: 'ag-a' });
  const tokAgB = () => signToken({ sub: 'u-ag-b', email: 'agb@demo.com', role: 'Agency Admin', name: 'Beta Admin', agencyId: 'ag-b' });

  it('enforces 23:59 IST inclusive expiry and 00:00 IST next-day expiration', () => {
    const pf = { ...mockDb.portfolios[0], expiryDate: '2026-12-07' };
    const beforeMidnight = new Date('2026-12-07T18:29:00.000Z'); // 23:59 IST
    const atMidnight = new Date('2026-12-07T18:30:00.000Z'); // 00:00 IST on 2026-12-08

    const stActive = computePortfolioExpiryState(pf, beforeMidnight);
    expect(stActive.isExpired).toBe(false);
    expect(stActive.expiryState).toBe('EXPIRING_SOON');
    expect(stActive.daysLeft).toBe(0);

    const stExpired = computePortfolioExpiryState(pf, atMidnight);
    expect(stExpired.isExpired).toBe(true);
    expect(stExpired.expiryState).toBe('EXPIRED');
    expect(stExpired.daysLeft).toBe(-1);
  });

  it('validates Agency expiryDate bounds on POST /api/portfolios', async () => {
    const pastRes = await fetch(`${baseUrl}/api/portfolios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({ name: 'Past PF', expiryDate: addDaysIst(-1) }),
    });
    expect(pastRes.status).toBe(400);

    const tooFarRes = await fetch(`${baseUrl}/api/portfolios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({ name: 'Far PF', expiryDate: addDaysIst(120) }),
    });
    expect(tooFarRes.status).toBe(400);

    const okRes = await fetch(`${baseUrl}/api/portfolios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({ name: 'Valid PF', expiryDate: addDaysIst(30) }),
    });
    expect(okRes.status).toBe(201);
    const data = await okRes.json();
    expect(data.portfolio.expiryDate).toBe(addDaysIst(30));
    expect(data.portfolio.originalExpiryDate).toBe(addDaysIst(30));
  });

  it('blocks Employee from expired portfolios and allows active portfolios', async () => {
    const pfRes = await fetch(`${baseUrl}/api/portfolios`, {
      headers: { Authorization: `Bearer ${tokEmpA()}` },
    });
    expect(pfRes.status).toBe(200);
    const pfJson = await pfRes.json();
    expect(pfJson.portfolios.map((p: { id: string }) => p.id)).toEqual(['pf-active']);

    const allocAllRes = await fetch(`${baseUrl}/api/allocations`, {
      headers: { Authorization: `Bearer ${tokEmpA()}` },
    });
    expect(allocAllRes.status).toBe(200);
    const allocAll = await allocAllRes.json();
    expect(allocAll.items.map((a: { id: string }) => a.id)).toEqual(['acc-act-1']);

    const allocExpRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-expired`, {
      headers: { Authorization: `Bearer ${tokEmpA()}` },
    });
    expect(allocExpRes.status).toBe(403);
    const errBody = await allocExpRes.json();
    expect(errBody.code).toBe('PORTFOLIO_EXPIRED');

    const fbExpRes = await fetch(`${baseUrl}/api/allocations/acc-exp-cur/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ callStatus: 'Connected', disposition: 'PTP', remarks: 'Test remark' }),
    });
    expect(fbExpRes.status).toBe(403);
    expect((await fbExpRes.json()).code).toBe('PORTFOLIO_EXPIRED');

    const fbActRes = await fetch(`${baseUrl}/api/allocations/acc-act-1/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ callStatus: 'Connected', disposition: 'PTP', remarks: 'Promised tomorrow' }),
    });
    expect(fbActRes.status).toBe(201);
  });

  it('keeps Agency read-only on expired portfolios within 6 months and blocks writes with 409', async () => {
    const readRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-expired`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(readRes.status).toBe(200);
    const readJson = await readRes.json();
    expect(readJson.portfolioExpired).toBe(true);
    expect(readJson.items.map((a: { id: string }) => a.id)).toEqual(['acc-exp-cur']);

    // >6 months without grant blocked
    const oldRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-expired&dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(oldRes.status).toBe(403);

    // Add record to expired portfolio -> 409 PORTFOLIO_EXPIRED
    const addRes = await fetch(`${baseUrl}/api/allocations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({
        portfolioId: 'pf-expired',
        accountNumber: 'NEW-999',
        customerName: 'Blocked Borrower',
        phone: '+919876543210',
        allocationDate: curMonthDate,
      }),
    });
    expect(addRes.status).toBe(409);
    expect((await addRes.json()).code).toBe('PORTFOLIO_EXPIRED');

    // Upload to expired portfolio -> 409 PORTFOLIO_EXPIRED
    const upRes = await fetch(`${baseUrl}/api/portfolios/pf-expired/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({
        fileName: 'test.csv',
        rows: [{ account_no: 'U-1', customer_name: 'Test', mobile: '9876543210', allocation_date: curMonthDate }],
      }),
    });
    expect(upRes.status).toBe(409);
    expect((await upRes.json()).code).toBe('PORTFOLIO_EXPIRED');

    // Edit & Delete on expired portfolio -> 409 PORTFOLIO_EXPIRED
    const editRes = await fetch(`${baseUrl}/api/allocations/acc-exp-cur`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({ customerName: 'Changed' }),
    });
    expect(editRes.status).toBe(409);

    const delRes = await fetch(`${baseUrl}/api/allocations/acc-exp-cur`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(delRes.status).toBe(409);
  });

  it('reactivates expired portfolio via EXPIRY_EXTENSION request approval and Admin direct edit', async () => {
    const reqRes = await fetch(`${baseUrl}/api/data-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgA()}` },
      body: JSON.stringify({
        requestType: 'EXPIRY_EXTENSION',
        portfolioId: 'pf-expired',
        requestedExpiryDate: addDaysIst(20),
        reason: 'Client approved 20-day extension',
      }),
    });
    expect(reqRes.status).toBe(201);
    const reqId = (await reqRes.json()).request.id;

    const decRes = await fetch(`${baseUrl}/api/data-requests/${reqId}/decision`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokSA()}` },
      body: JSON.stringify({ decision: 'APPROVED', decisionNote: 'Approved for 20 days' }),
    });
    expect(decRes.status).toBe(200);

    // Employee can now access the previously expired portfolio!
    const empRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-expired`, {
      headers: { Authorization: `Bearer ${tokEmpA()}` },
    });
    expect(empRes.status).toBe(200);
    expect((await empRes.json()).items.map((i: { id: string }) => i.id)).toEqual(['acc-exp-cur']);
    expect(mockDb.portfolioExpiryHistory.length).toBe(1);

    // Admin can also directly edit expiry
    const adminEdit = await fetch(`${baseUrl}/api/portfolios/pf-active/expiry`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAdmin()}` },
      body: JSON.stringify({ expiryDate: addDaysIst(45), reason: 'Admin direct extension' }),
    });
    expect(adminEdit.status).toBe(200);
  });

  it('enforces cross-agency isolation on portfolios and expiry updates', async () => {
    const res = await fetch(`${baseUrl}/api/portfolios/pf-active/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokAgB()}` },
      body: JSON.stringify({
        fileName: 'evil.csv',
        rows: [{ account_no: 'X-1', customer_name: 'X', mobile: '9876543210', allocation_date: curMonthDate }],
      }),
    });
    expect(res.status).toBe(403);
  });

  it('runs daily expiry sync & reminders idempotently without deleting any accounts', () => {
    const pfExpiredButActiveStatus = {
      ...mockDb.portfolios[0],
      id: 'pf-sync-test',
      status: 'Active' as const,
      expiryDate: addDaysIst(-2),
    };
    const pfExpiringIn3Days = {
      ...mockDb.portfolios[0],
      id: 'pf-rem-test',
      status: 'Active' as const,
      expiryDate: addDaysIst(3),
    };
    mockDb.portfolios.push(pfExpiredButActiveStatus, pfExpiringIn3Days);
    const beforeCount = mockDb.accounts.length;

    const sync1 = runDailyExpirySync();
    expect(sync1.expiredPortfoliosCount).toBe(1);
    expect(pfExpiredButActiveStatus.status).toBe('EXPIRED');
    expect(mockDb.accounts.length).toBe(beforeCount);

    // Idempotent second run
    const sync2 = runDailyExpirySync();
    expect(sync2.expiredPortfoliosCount).toBe(0);

    const rem1 = runExpiryReminders();
    expect(rem1.notificationsSent).toBeGreaterThanOrEqual(1);
    const notifCountAfterFirst = mockDb.notifications.length;

    const rem2 = runExpiryReminders();
    expect(rem2.notificationsSent).toBe(0);
    expect(mockDb.notifications.length).toBe(notifCountAfterFirst);
  });
});
