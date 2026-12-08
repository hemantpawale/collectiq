import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import { getAccountAllocationDate, getPortfolioAllocationStats } from '../services/allocationPolicy.ts';
import allocationsApiRoutes from './allocationsApi.ts';

function signToken(payload: {
  sub: string;
  email: string;
  role: string;
  name: string;
  agencyId: string | null;
}) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Allocations RBAC, 6-Month Rolling Window, Grants & Audit Policy', () => {
  let server: http.Server;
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
    app.use('/api', allocationsApiRoutes);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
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
    mockDb.agencies = [
      {
        id: 'ag-a',
        agencyName: 'Agency A',
        contactEmail: 'a@demo.com',
        contactPhone: '+919000000001',
        maxSeats: 10,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: 'ag-b',
        agencyName: 'Agency B',
        contactEmail: 'b@demo.com',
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
        id: 'u-adm',
        agencyId: null,
        name: 'Admin',
        email: 'adm@demo.com',
        passwordHash: 'x',
        role: 'Admin',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'AD',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-aga',
        agencyId: 'ag-a',
        name: 'Agency A Admin',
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
        id: 'u-emp',
        agencyId: 'ag-a',
        name: 'Employee A',
        email: 'emp@demo.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'EA',
        active: true,
        lastLogin: '',
      },
    ];
    mockDb.accounts = [
      {
        id: 'acc-cur-a',
        agencyId: 'ag-a',
        accountNumber: 'AC-CUR-A',
        customerName: 'Current Borrower A',
        crNumber: 'CR1',
        phone: '+919876543210',
        altPhone: '',
        email: '',
        address: '',
        city: 'Mumbai',
        source: 'Seed',
        campaign: 'PL',
        group: 'Std',
        bucket: '0-30',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: 'u-emp',
        agentName: 'Employee A',
        principalAmount: 100000,
        overdueAmount: 15000,
        ptpAmount: 0,
        dpd: 12,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        allocationDate: curMonthDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
      {
        id: 'acc-old-a',
        agencyId: 'ag-a',
        accountNumber: 'AC-OLD-A',
        customerName: 'Archived Borrower A',
        crNumber: 'CR2',
        phone: '+919876543211',
        altPhone: '',
        email: '',
        address: '',
        city: 'Delhi',
        source: 'Seed',
        campaign: 'PL',
        group: 'Std',
        bucket: '90+',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: 'u-emp',
        agentName: 'Employee A',
        principalAmount: 200000,
        overdueAmount: 45000,
        ptpAmount: 0,
        dpd: 180,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '6-12M',
        allocationDate: oldEightMonthsDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
      {
        id: 'acc-cur-b',
        agencyId: 'ag-b',
        accountNumber: 'AC-CUR-B',
        customerName: 'Current Borrower B',
        crNumber: 'CR3',
        phone: '+919876543212',
        altPhone: '',
        email: '',
        address: '',
        city: 'Pune',
        source: 'Seed',
        campaign: 'PL',
        group: 'Std',
        bucket: '0-30',
        tcl: 'Std',
        fosId: '',
        fosName: '',
        agentId: '',
        agentName: '',
        principalAmount: 120000,
        overdueAmount: 20000,
        ptpAmount: 0,
        dpd: 15,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        allocationDate: curMonthDate,
        lastContactedAt: '',
        nextFollowUpAt: '',
        status: 'Active',
      },
    ];
    mockDb.dataRequests = [];
    mockDb.dataGrants = [];
    mockDb.allocationWindows = [];
    mockDb.allocationFeedback = [];
    mockDb.auditLogs = [];
  });

  it('enforces Employee current-month lock, view-only, and feedback submission', async () => {
    const empTok = signToken({ sub: 'u-emp', email: 'emp@demo.com', role: 'Employee', name: 'Employee A', agencyId: 'ag-a' });

    const okRes = await fetch(`${baseUrl}/api/allocations`, { headers: { Authorization: `Bearer ${empTok}` } });
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.items.map((i: { id: string }) => i.id)).toEqual(['acc-cur-a']);

    const oldRes = await fetch(`${baseUrl}/api/allocations?dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}`, {
      headers: { Authorization: `Bearer ${empTok}` },
    });
    expect(oldRes.status).toBe(403);

    const addRes = await fetch(`${baseUrl}/api/allocations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountNumber: 'X1', customerName: 'Test', phone: '9876543210', allocationDate: curMonthDate }),
    });
    expect(addRes.status).toBe(403);

    const fbRes = await fetch(`${baseUrl}/api/allocations/acc-cur-a/feedback`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${empTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ callStatus: 'Connected', disposition: 'PTP', remarks: 'Promised tomorrow', ptpDate: curMonthDate, ptpAmount: 5000 }),
    });
    expect(fbRes.status).toBe(201);
  });

  it('enforces Agency 6-month limit, agency isolation, and Data Request -> Grant -> Revoke lifecycle', async () => {
    const agTok = signToken({ sub: 'u-aga', email: 'aga@demo.com', role: 'Agency Admin', name: 'Agency A Admin', agencyId: 'ag-a' });
    const saTok = signToken({ sub: 'u-sa', email: 'sa@demo.com', role: 'Super Admin', name: 'Super Admin', agencyId: null });

    // Agency blocked from 8-month-old data without grant
    const blocked = await fetch(`${baseUrl}/api/allocations?dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}`, {
      headers: { Authorization: `Bearer ${agTok}` },
    });
    expect(blocked.status).toBe(403);

    // Agency cannot edit Agency B account
    const crossEdit = await fetch(`${baseUrl}/api/allocations/acc-cur-b`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${agTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerName: 'Hacked' }),
    });
    expect(crossEdit.status).toBe(403);

    // Agency requests older data
    const reqRes = await fetch(`${baseUrl}/api/data-requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${agTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateFrom: oldEightMonthsDate, dateTo: oldEightMonthsDate, reason: 'Audit check' }),
    });
    expect(reqRes.status).toBe(201);
    const reqId = (await reqRes.json()).request.id;

    // Super Admin approves -> Grant created
    const decRes = await fetch(`${baseUrl}/api/data-requests/${reqId}/decision`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'APPROVED', accessMode: 'VIEW_ONLY', expiryDays: 15 }),
    });
    expect(decRes.status).toBe(200);
    const grantId = (await decRes.json()).grant.id;

    // Agency now sees archived record with isGranted: true when includeGranted=true
    const grantedRes = await fetch(
      `${baseUrl}/api/allocations?dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}&includeGranted=true`,
      { headers: { Authorization: `Bearer ${agTok}` } },
    );
    expect(grantedRes.status).toBe(200);
    const grantedData = await grantedRes.json();
    const oldItem = grantedData.items.find((i: { id: string }) => i.id === 'acc-old-a');
    expect(oldItem).toBeTruthy();
    expect(oldItem.isGranted).toBe(true);

    // Super Admin revokes grant -> immediately disappears
    const revRes = await fetch(`${baseUrl}/api/data-grants/${grantId}/revoke`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${saTok}` },
    });
    expect(revRes.status).toBe(200);

    const afterRevoke = await fetch(
      `${baseUrl}/api/allocations?dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}&includeGranted=true`,
      { headers: { Authorization: `Bearer ${agTok}` } },
    );
    const afterData = await afterRevoke.json();
    expect(afterData.items.some((i: { id: string }) => i.id === 'acc-old-a')).toBe(false);
  });

  it('allows Admin full historical access and enforces soft-delete + Super Admin restore', async () => {
    const admTok = signToken({ sub: 'u-adm', email: 'adm@demo.com', role: 'Admin', name: 'Admin', agencyId: null });
    const saTok = signToken({ sub: 'u-sa', email: 'sa@demo.com', role: 'Super Admin', name: 'Super Admin', agencyId: null });

    const allRes = await fetch(`${baseUrl}/api/allocations?dateFrom=${oldEightMonthsDate}&dateTo=${curMonthDate}`, {
      headers: { Authorization: `Bearer ${admTok}` },
    });
    expect(allRes.status).toBe(200);
    expect((await allRes.json()).total).toBe(3);

    const delRes = await fetch(`${baseUrl}/api/allocations/acc-cur-a`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${admTok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Test soft delete' }),
    });
    expect(delRes.status).toBe(200);
    expect(mockDb.accounts.find((a) => a.id === 'acc-cur-a')?.deletedAt).toBeTruthy();

    const restoreRes = await fetch(`${baseUrl}/api/allocations/acc-cur-a/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saTok}` },
    });
    expect(restoreRes.status).toBe(200);
    expect(mockDb.accounts.find((a) => a.id === 'acc-cur-a')?.deletedAt).toBeNull();
  });

  it('normalizes timezone-sensitive ISO allocation dates in Asia/Kolkata (IST)', () => {
    const baseAcc = { ...mockDb.accounts[0] };
    expect(getAccountAllocationDate({ ...baseAcc, allocationDate: '2026-11-30T20:00:00.000Z' })).toBe('2026-12-01');
    expect(getAccountAllocationDate({ ...baseAcc, allocationDate: '2026-12-31T18:29:00.000Z' })).toBe('2026-12-31');
    expect(getAccountAllocationDate({ ...baseAcc, allocationDate: '2026-12-31T18:30:00.000Z' })).toBe('2027-01-01');
  });

  it('reports unallocated pool stats for Employee when portfolio has 0 assigned accounts and returns assigned row once allocated', async () => {
    const pf = {
      id: 'pf-testing-data',
      agencyId: 'ag-a',
      name: 'Testing Data',
      code: 'TESTDATA',
      productType: 'Personal Loan',
      bucket: '0-30',
      minOverdueAmount: 0,
      maxOverdueAmount: 1000000,
      minLoanAmount: 0,
      maxLoanAmount: 5000000,
      allocationFrom: curMonthDate,
      allocationTo: curMonthDate,
      status: 'Active' as const,
      createdBy: 'u-ag-a',
      createdAt: curMonthDate,
      updatedAt: curMonthDate,
    };
    mockDb.portfolios = [pf];
    mockDb.accounts = [
      {
        ...mockDb.accounts[0],
        id: 'acc-td-1',
        portfolioId: 'pf-testing-data',
        campaign: 'Testing Data',
        agentId: '',
        agentName: '',
        allocationDate: curMonthDate,
      },
      {
        ...mockDb.accounts[0],
        id: 'acc-td-2',
        accountNumber: 'ACC-TD-2',
        portfolioId: 'pf-testing-data',
        campaign: 'Testing Data',
        agentId: '',
        agentName: '',
        allocationDate: curMonthDate,
      },
    ];

    expect(getPortfolioAllocationStats(pf)).toMatchObject({
      accountCount: 2,
      allocatedCount: 0,
      unallocatedCount: 2,
    });

    const empTok = signToken({ sub: 'u-emp', email: 'emp@demo.com', role: 'Employee', name: 'Employee A', agencyId: 'ag-a' });
    const emptyRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-testing-data`, {
      headers: { Authorization: `Bearer ${empTok}` },
    });
    expect(emptyRes.status).toBe(200);
    const emptyJson = await emptyRes.json();
    expect(emptyJson.items).toHaveLength(0);
    expect(emptyJson.portfolioStats).toEqual({
      totalInPortfolio: 2,
      allocatedInPortfolio: 0,
      unallocatedInPortfolio: 2,
    });

    // Now assign 1 account to Employee A
    mockDb.accounts[0].agentId = 'u-emp';
    mockDb.accounts[0].agentName = 'Employee A';
    expect(getPortfolioAllocationStats(pf)).toMatchObject({
      accountCount: 2,
      allocatedCount: 1,
      unallocatedCount: 1,
    });

    const assignedRes = await fetch(`${baseUrl}/api/allocations?portfolioId=pf-testing-data`, {
      headers: { Authorization: `Bearer ${empTok}` },
    });
    expect(assignedRes.status).toBe(200);
    const assignedJson = await assignedRes.json();
    expect(assignedJson.items).toHaveLength(1);
    expect(assignedJson.items[0].id).toBe('acc-td-1');
  });
});
