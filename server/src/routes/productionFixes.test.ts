import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import { TelephonyProvider } from '../telephony/provider.ts';
import { createTelephonyRouter } from '../telephony/routes.ts';
import { telephonyStore } from '../telephony/store.ts';
import accountsRouter from './accounts.ts';
import { createAgencyVoiceCallingRouter } from './agencyVoiceCalling.ts';
import dashboardRouter from './dashboard.ts';

function makeToken(sub: string, role: 'Super Admin' | 'Agency Admin' | 'Employee', agencyId: string | null, name: string) {
  return jwt.sign({ sub, email: `${sub}@test.com`, role, name, agencyId }, JWT_SECRET, { expiresIn: '1h' });
}

async function apiReq(
  baseUrl: string,
  method: string,
  path: string,
  token: string,
  body?: unknown,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ status: number; body: Record<string, any> }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, body: json };
}

describe('Solvance Production Issue Resolution E2E QA', () => {
  let server: http.Server;
  let baseUrl: string;
  let placeCallSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    const nowIso = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-1',
        agencyName: 'Alpha Agency',
        contactEmail: 'alpha@test.com',
        contactPhone: '+919800000001',
        defaultDid: '+918064272029',
        maxSeats: 20,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'ag-2',
        agencyName: 'Beta Agency',
        contactEmail: 'beta@test.com',
        contactPhone: '+919800000002',
        defaultDid: '+918064272030',
        maxSeats: 20,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.users = [
      {
        id: 'usr-0',
        agencyId: null,
        name: 'Super Admin',
        email: 'sa@test.com',
        passwordHash: 'x',
        role: 'Super Admin',
        status: 'Available',
        team: 'Platform',
        avatarInitials: 'SA',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-a1',
        agencyId: 'ag-1',
        name: 'Alpha Admin',
        email: 'a1@test.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Management',
        avatarInitials: 'AA',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-e1',
        agencyId: 'ag-1',
        name: 'Caller A',
        email: 'ca@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'CA',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-e2',
        agencyId: 'ag-1',
        name: 'Caller B',
        email: 'cb@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'CB',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-e3',
        agencyId: 'ag-1',
        name: 'Caller C',
        email: 'cc@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'CC',
        active: true,
        lastLogin: nowIso,
      },
    ];
    mockDb.assignedNumbers = [
      {
        id: 'did-1',
        agencyId: 'ag-1',
        assignedUserId: 'usr-e1',
        phoneNumber: '+918064272029',
        status: 'active',
        assignedBy: 'usr-0',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.roleCallingPermissions = [];
    mockDb.dataVisibilityRules = [];
    mockDb.portfolios = [];
    mockDb.accounts = [
      {
        id: 'acc-a',
        agencyId: 'ag-1',
        accountNumber: 'LN-A-001',
        customerName: 'Customer A',
        crNumber: 'CR-A',
        phone: '+919811112222',
        altPhone: '+919811113333',
        email: 'custa@test.com',
        address: 'MG Road',
        city: 'Pune',
        source: 'Excel',
        campaign: 'Personal Loan',
        group: 'G1',
        bucket: 'B1',
        tcl: 'T1',
        fosId: '',
        fosName: '',
        agentId: 'usr-e1',
        agentName: 'Caller A',
        principalAmount: 50000,
        overdueAmount: 12000,
        ptpAmount: 0,
        dpd: 45,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        lastContactedAt: nowIso,
        nextFollowUpAt: nowIso,
        productName: 'Personal Loan Flexi',
        productType: 'Unsecured',
        loanType: 'Term Loan',
        loanAccountNumber: 'LN-A-001',
        loanAmount: 100000,
        lenderName: 'Demo FinCorp',
        extraJson: { branchCode: 'PNQ-01' },
        status: 'Active',
      },
      {
        id: 'acc-b',
        agencyId: 'ag-1',
        accountNumber: 'LN-B-001',
        customerName: 'Customer B',
        crNumber: 'CR-B',
        phone: '+919822221111',
        altPhone: '',
        email: 'custb@test.com',
        address: 'Baner',
        city: 'Pune',
        source: 'Excel',
        campaign: 'Personal Loan',
        group: 'G1',
        bucket: 'B1',
        tcl: 'T1',
        fosId: '',
        fosName: '',
        agentId: 'usr-e2',
        agentName: 'Caller B',
        principalAmount: 40000,
        overdueAmount: 8000,
        ptpAmount: 0,
        dpd: 30,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        lastContactedAt: nowIso,
        nextFollowUpAt: nowIso,
        status: 'Active',
      },
      {
        id: 'acc-unalloc',
        agencyId: 'ag-1',
        accountNumber: 'LN-U-001',
        customerName: 'Unallocated Cust',
        crNumber: 'CR-U',
        phone: '+919833331111',
        altPhone: '',
        email: 'custu@test.com',
        address: 'Wakad',
        city: 'Pune',
        source: 'Excel',
        campaign: 'Personal Loan',
        group: 'G1',
        bucket: 'B1',
        tcl: 'T1',
        fosId: '',
        fosName: '',
        agentId: '',
        agentName: 'Unassigned',
        principalAmount: 20000,
        overdueAmount: 5000,
        ptpAmount: 0,
        dpd: 15,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        lastContactedAt: nowIso,
        nextFollowUpAt: nowIso,
        status: 'Active',
      },
      {
        id: 'acc-ag2',
        agencyId: 'ag-2',
        accountNumber: 'LN-AG2-001',
        customerName: 'Other Agency Cust',
        crNumber: 'CR-2',
        phone: '+919844441111',
        altPhone: '',
        email: 'other@test.com',
        address: 'Mumbai',
        city: 'Mumbai',
        source: 'Excel',
        campaign: 'Auto Loan',
        group: 'G2',
        bucket: 'B2',
        tcl: 'T2',
        fosId: '',
        fosName: '',
        agentId: '',
        agentName: 'Unassigned',
        principalAmount: 30000,
        overdueAmount: 9000,
        ptpAmount: 0,
        dpd: 60,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '3-6M',
        lastContactedAt: nowIso,
        nextFollowUpAt: nowIso,
        status: 'Active',
      },
    ];
    mockDb.allocations = [];
    mockDb.history = [];
    mockDb.auditLogs = [];
    telephonyStore.calls = [];
    telephonyStore.numbers = [
      { id: 'num-1', number: '+918064272029', label: 'Alpha DID', applicationId: 'app-1', active: true, status: 'active' },
    ];

    placeCallSpy = vi.fn(async (input) => {
      const uuid = `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const rec = {
        id: uuid,
        callUuid: uuid,
        internalCallId: uuid,
        providerCallId: `vbz-${uuid}`,
        vobizCallUuid: `vbz-${uuid}`,
        direction: 'outbound' as const,
        from: input.from,
        to: input.to,
        maskedFrom: input.from,
        maskedTo: '+91 ••••• 2222',
        accountId: input.accountId,
        accountNumber: input.accountNumber,
        agentId: input.agentId,
        agentName: input.agentName,
        status: 'initiating' as const,
        startedAt: new Date().toISOString(),
        durationSec: 0,
        billsec: 0,
        costInr: 0,
        recordingReady: false,
      };
      telephonyStore.calls.unshift(rec);
      return rec;
    });

    const mockProvider = {
      placeCall: placeCallSpy,
      hangup: vi.fn(async () => {}),
      hold: vi.fn(async () => {}),
      transfer: vi.fn(async () => {}),
      sendDigits: vi.fn(async () => {}),
      getRecording: vi.fn(async () => null),
      fetchRecordingAudio: vi.fn(async () => null),
      startCallRecording: vi.fn(async () => {}),
      listCalls: vi.fn(async () => []),
      getPurchasedNumbers: vi.fn(async () => []),
      getAccountBalance: vi.fn(async () => ({
        balanceInr: 1000,
        availableBalance: 1000,
        reservedFunds: 0,
        promotionalBalance: 0,
        currency: 'INR',
        lowBalanceThreshold: 100,
        status: 'active',
      })),
      createEndpoint: vi.fn(async () => ({ endpointId: 'ep', username: 'u', sipDomain: 'd', status: 'active' })),
      deleteEndpoint: vi.fn(async () => {}),
      testConnection: vi.fn(async () => ({ ok: true, mode: 'vobiz', message: 'ok' })),
      syncCdrs: vi.fn(async () => 0),
    } as unknown as TelephonyProvider;

    const ioMock = { emit: vi.fn() } as unknown as import('socket.io').Server;
    const app = express();
    app.use(express.json());
    app.use('/api/accounts', accountsRouter);
    app.use('/api/dashboard', dashboardRouter);
    app.use('/api/telephony', createTelephonyRouter(mockProvider, ioMock));
    app.use('/api', createAgencyVoiceCallingRouter(mockProvider));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('enforces caller-specific allocation (no unallocated or cross-caller leaks) across accounts, dashboard, and direct URLs', async () => {
    const tA = makeToken('usr-e1', 'Employee', 'ag-1', 'Caller A');
    const tB = makeToken('usr-e2', 'Employee', 'ag-1', 'Caller B');
    const tC = makeToken('usr-e3', 'Employee', 'ag-1', 'Caller C');

    const resA = await apiReq(baseUrl, 'GET', '/api/accounts?period=all', tA);
    expect(resA.status).toBe(200);
    expect(resA.body.items.map((a: { id: string }) => a.id)).toEqual(['acc-a']);

    const resB = await apiReq(baseUrl, 'GET', '/api/accounts?period=all', tB);
    expect(resB.status).toBe(200);
    expect(resB.body.items.map((a: { id: string }) => a.id)).toEqual(['acc-b']);

    // Caller C has zero allocated accounts -> must see empty queue, NOT unallocated accounts
    const resC = await apiReq(baseUrl, 'GET', '/api/accounts?period=all', tC);
    expect(resC.status).toBe(200);
    expect(resC.body.items).toHaveLength(0);

    // Dashboard scoped to Caller A only
    const dashA = await apiReq(baseUrl, 'GET', '/api/dashboard?period=all', tA);
    expect(dashA.status).toBe(200);
    expect(dashA.body.totalMatched).toBe(1);

    // Direct URL access by Caller B to Caller A's account -> 403
    const directDenied = await apiReq(baseUrl, 'GET', '/api/accounts/acc-a', tB);
    expect(directDenied.status).toBe(403);
  });

  it('synchronizes account allocation dropdown IDs, preserves product fields, and audits reassignments', async () => {
    const tAdmin = makeToken('usr-a1', 'Agency Admin', 'ag-1', 'Alpha Admin');
    const tA = makeToken('usr-e1', 'Employee', 'ag-1', 'Caller A');
    const tB = makeToken('usr-e2', 'Employee', 'ag-1', 'Caller B');

    const detail = await apiReq(baseUrl, 'GET', '/api/accounts/acc-a', tAdmin);
    expect(detail.status).toBe(200);
    expect(detail.body.account.productName).toBe('Personal Loan Flexi');
    expect(detail.body.account.lenderName).toBe('Demo FinCorp');
    expect(detail.body.account.extraJson.branchCode).toBe('PNQ-01');
    // Authoritative agentId matches dropdown agents list
    expect(detail.body.agents.some((a: { id: string }) => a.id === detail.body.account.agentId)).toBe(true);

    // Reassign acc-a from Caller A to Caller B
    const reassign = await apiReq(baseUrl, 'PATCH', '/api/accounts/acc-a/assign', tAdmin, {
      agentId: 'usr-e2',
      reason: 'Load balancing',
    });
    expect(reassign.status).toBe(200);
    expect(reassign.body.account.agentId).toBe('usr-e2');
    expect(reassign.body.account.agentName).toBe('Caller B');

    const afterA = await apiReq(baseUrl, 'GET', '/api/accounts?period=all', tA);
    expect(afterA.body.items).toHaveLength(0);
    const afterB = await apiReq(baseUrl, 'GET', '/api/accounts?period=all', tB);
    expect(afterB.body.items.map((a: { id: string }) => a.id)).toEqual(['acc-a', 'acc-b']);
  });

  it('dials masked customer numbers securely via opaque accountId without exposing real phone to caller', async () => {
    const tA = makeToken('usr-e1', 'Employee', 'ag-1', 'Caller A');
    const tB = makeToken('usr-e2', 'Employee', 'ag-1', 'Caller B');

    // Caller A sees masked phone in GET /api/accounts/acc-a
    const detailA = await apiReq(baseUrl, 'GET', '/api/accounts/acc-a', tA);
    expect(detailA.body.account.phone).not.toContain('9811112222');
    expect(detailA.body.account.hasPhone).toBe(true);
    expect(detailA.body.account.phoneMasked).toBe(true);

    // Server-mediated click-to-call resolves actual +919811112222 on backend
    const callRes = await apiReq(baseUrl, 'POST', '/api/telephony/calls/dial-account', tA, {
      accountId: 'acc-a',
      contactType: 'primary',
    });
    expect(callRes.status).toBe(201);
    expect(placeCallSpy).toHaveBeenCalledWith(
      expect.objectContaining({ to: '+919811112222', accountId: 'acc-a' }),
    );
    // Masked in client response
    expect(callRes.body.call.to).not.toContain('9811112222');

    // Alt phone click-to-call
    const altRes = await apiReq(baseUrl, 'POST', '/api/telephony/calls/dial-account', tA, {
      accountId: 'acc-a',
      contactType: 'alt',
    });
    expect(altRes.status).toBe(201);
    expect(placeCallSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ to: '+919811113333', accountId: 'acc-a' }),
    );

    // Caller B cannot dial Caller A's account
    const blocked = await apiReq(baseUrl, 'POST', '/api/telephony/calls/dial-account', tB, {
      accountId: 'acc-a',
    });
    expect(blocked.status).toBe(403);
  });

  it('allows Super Admin to configure role-based mobile permissions', async () => {
    const tSA = makeToken('usr-0', 'Super Admin', null, 'Super Admin');
    const tA = makeToken('usr-e1', 'Employee', 'ag-1', 'Caller A');

    const putRes = await apiReq(baseUrl, 'PUT', '/api/superadmin/calling-permissions', tSA, {
      role: 'Employee',
      viewFullMobile: false,
      viewMaskedMobile: true,
      clickToCall: false,
      clickToCallAlt: false,
      copyMobile: false,
      exportMobile: false,
      editMobile: false,
      manualDial: false,
    });
    expect(putRes.status).toBe(200);

    const deniedDial = await apiReq(baseUrl, 'POST', '/api/telephony/calls/dial-account', tA, {
      accountId: 'acc-a',
    });
    expect(deniedDial.status).toBe(403);
    expect(deniedDial.body.code).toBe('CLICK_TO_CALL_DISABLED');
  });

  it('supports optional per-user Device SIM (tel:) calling mode with ₹0 VoBiz credits and full-mobile guard', async () => {
    const tAdmin = makeToken('usr-a1', 'Agency Admin', 'ag-1', 'Alpha Admin');
    const tA = makeToken('usr-e1', 'Employee', 'ag-1', 'Caller A');

    // Switch Caller A to device_sim mode
    const switchRes = await apiReq(baseUrl, 'PATCH', '/api/telephony/my-calling-mode', tA, {
      callingMode: 'device_sim',
    });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.callingMode).toBe('device_sim');

    // Caller A lacks viewFullMobile by default -> blocked from Device SIM (prevents leaking masked number to tel:)
    const maskedBlocked = await apiReq(baseUrl, 'POST', '/api/telephony/calls/device-sim-log', tA, {
      accountId: 'acc-a',
    });
    expect(maskedBlocked.status).toBe(403);
    expect(maskedBlocked.body.code).toBe('FULL_MOBILE_PERMISSION_REQUIRED');

    // Agency Admin has viewFullMobile -> succeeds with tel:+919811112222 and ₹0 VoBiz cost
    const adminSim = await apiReq(baseUrl, 'POST', '/api/telephony/calls/device-sim-log', tAdmin, {
      accountId: 'acc-a',
    });
    expect(adminSim.status).toBe(201);
    expect(adminSim.body.telUri).toBe('tel:+919811112222');
    expect(adminSim.body.call.costInr).toBe(0);
    expect(adminSim.body.call.source).toBe('device_sim');
  });
});
