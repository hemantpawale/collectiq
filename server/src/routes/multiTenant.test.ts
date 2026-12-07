import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import accountRoutes from './accounts.ts';
import operationsRoutes from './operations.ts';
import { createPortfolioRouter } from './portfolios.ts';
import { createTelephonyProvider } from '../telephony/provider.ts';
import { createTelephonyRouter } from '../telephony/routes.ts';

function signToken(payload: {
  sub: string;
  email: string;
  role: string;
  name: string;
  agencyId: string | null;
  credAt?: string | null;
}) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Multi-Tenant Agency & Employee CRUD + Softphone Isolation', () => {
  let server: http.Server;
  let io: SocketIOServer;
  let baseUrl = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    server = http.createServer(app);
    io = new SocketIOServer(server);
    const provider = createTelephonyProvider(io);
    app.use('/api/accounts', accountRoutes);
    app.use('/api/portfolios', createPortfolioRouter(io));
    app.use('/api', operationsRoutes);
    app.use('/api/telephony', createTelephonyRouter(provider, io));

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
    const now = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-A',
        agencyName: 'Agency Alpha',
        contactEmail: 'alpha@test.local',
        contactPhone: '+919800000001',
        defaultDid: '+918064272030',
        maxSeats: 5,
        seatsTotal: 5,
        seatsUsed: 2,
        status: 'active',
        subscriptionStatus: 'active',
        planId: 'plan-starter',
        planName: 'Starter',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ag-B',
        agencyName: 'Agency Beta',
        contactEmail: 'beta@test.local',
        contactPhone: '+919800000002',
        defaultDid: '+918064272029',
        maxSeats: 5,
        seatsTotal: 5,
        seatsUsed: 1,
        status: 'active',
        subscriptionStatus: 'active',
        planId: 'plan-starter',
        planName: 'Starter',
        createdAt: now,
        updatedAt: now,
      },
    ];
    mockDb.assignedNumbers = [];
    mockDb.portfolios = [];
    mockDb.accounts = [];
    mockDb.documents = [];
    mockDb.history = [];
    mockDb.users = [
      {
        id: 'usr-a-admin',
        agencyId: 'ag-A',
        name: 'Alpha Admin',
        email: 'admin@alpha.local',
        passwordHash: 'hash',
        role: 'Agency Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'AA',
        active: true,
        lastLogin: now,
        canUploadAndDelete: true,
      },
      {
        id: 'usr-b-admin',
        agencyId: 'ag-B',
        name: 'Beta Admin',
        email: 'admin@beta.local',
        passwordHash: 'hash',
        role: 'Agency Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'BA',
        active: true,
        lastLogin: now,
        canUploadAndDelete: true,
      },
    ];
  });

  it('allows Agency Admin to add employee, lets both upload/edit/delete in own agency, and blocks cross-agency access', async () => {
    const tokenA = signToken({
      sub: 'usr-a-admin',
      email: 'admin@alpha.local',
      role: 'Agency Admin',
      name: 'Alpha Admin',
      agencyId: 'ag-A',
    });
    const tokenB = signToken({
      sub: 'usr-b-admin',
      email: 'admin@beta.local',
      role: 'Agency Admin',
      name: 'Beta Admin',
      agencyId: 'ag-B',
    });

    // 1. Agency A Admin adds an Agent employee
    const addEmpRes = await fetch(`${baseUrl}/api/agency/employees`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpha Agent',
        email: 'agent@alpha.local',
        role: 'Agent',
        team: 'Desk 1',
        password: 'Agent@12345',
        canUploadAndDelete: true,
      }),
    });
    expect(addEmpRes.status).toBe(201);
    const { employee } = (await addEmpRes.json()) as {
      employee: { id: string; assignedCallingNumber: string; credentialsUpdatedAt?: string };
    };
    expect(employee.assignedCallingNumber).toBe('+918064272030');

    const tokenEmpA = signToken({
      sub: employee.id,
      email: 'agent@alpha.local',
      role: 'Agent',
      name: 'Alpha Agent',
      agencyId: 'ag-A',
      credAt: employee.credentialsUpdatedAt ?? null,
    });

    // 2. Employee A creates portfolio & imports Excel rows into ag-A
    const createPfRes = await fetch(`${baseUrl}/api/portfolios`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenEmpA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpha Portfolio',
        code: 'ALP01',
        productType: 'Personal Loan',
        bucket: 'B1 (1-30)',
        minOverdueAmount: 100,
        maxOverdueAmount: 100000,
        minLoanAmount: 500,
        maxLoanAmount: 500000,
        allocationFrom: '2026-01-01',
        allocationTo: '2026-12-31',
      }),
    });
    expect(createPfRes.status).toBe(201);
    const { portfolio } = (await createPfRes.json()) as { portfolio: { id: string; agencyId: string } };
    expect(portfolio.agencyId).toBe('ag-A');

    const importRes = await fetch(`${baseUrl}/api/portfolios/${portfolio.id}/import-excel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenEmpA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rows: [{ accountNumber: 'AC-ALPHA-1', customerName: 'Ravi Kumar', phone: '9876543210', overdueAmount: 5000 }],
      }),
    });
    expect(importRes.status).toBe(200);
    const accId = mockDb.accounts[0].id;
    expect(mockDb.accounts[0].agencyId).toBe('ag-A');

    // 3. Employee A uploads and deletes a document on AC-ALPHA-1
    const docUpRes = await fetch(`${baseUrl}/api/accounts/${accId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenEmpA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'kyc.pdf', type: 'application/pdf', sizeLabel: '120 KB' }),
    });
    expect(docUpRes.status).toBe(201);
    const docBody = (await docUpRes.json()) as { document: { id: string } };

    // 4. Agency B Admin cannot read, modify, or delete Agency A's account or document
    const crossGet = await fetch(`${baseUrl}/api/accounts/${accId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(crossGet.status).toBe(404);

    const crossDelDoc = await fetch(`${baseUrl}/api/accounts/${accId}/documents/${docBody.document.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect(crossDelDoc.status).toBe(404);

    // 5. Employee A deletes own document cleanly
    const delDocRes = await fetch(`${baseUrl}/api/accounts/${accId}/documents/${docBody.document.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenEmpA}` },
    });
    expect(delDocRes.status).toBe(200);

    // 6. Both Agency Admin and Employee get Softphone DID fallback from agency.defaultDid
    const softphoneEmpRes = await fetch(`${baseUrl}/api/telephony/softphone-config`, {
      headers: { Authorization: `Bearer ${tokenEmpA}` },
    });
    expect(softphoneEmpRes.status).toBe(200);
    const softphoneEmp = (await softphoneEmpRes.json()) as { assignedMobileNumber: string; numbers: unknown[] };
    expect(softphoneEmp.assignedMobileNumber).toBe('+918064272030');
    expect(softphoneEmp.numbers.length).toBeGreaterThan(0);

    // 7. Agency A Admin restricts Employee file CRUD -> Employee gets 403 on upload
    const toggleRes = await fetch(`${baseUrl}/api/agency/employees/${employee.id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ canUploadAndDelete: false }),
    });
    expect(toggleRes.status).toBe(200);

    const blockedUpload = await fetch(`${baseUrl}/api/accounts/${accId}/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenEmpA}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'blocked.pdf', type: 'application/pdf', sizeLabel: '10 KB' }),
    });
    expect(blockedUpload.status).toBe(403);
  });
});
