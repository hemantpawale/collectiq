import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { applySnapshotToMemory, snapshotDatabase } from '../data/persistence.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import { TelephonyProvider } from '../telephony/provider.ts';
import { telephonyStore } from '../telephony/store.ts';
import { createAutoDialAndRemindersRouter } from './autoDialAndReminders.ts';
import { createInvoicesBillingRouter } from './invoicesBilling.ts';
import { createPortfolioSettingsRouter } from './portfolioSettings.ts';
import { createReportsAndHistoryRouter, HISTORY_VIEWS, REPORT_TYPES } from './reportsAndHistory.ts';
import { createTasksAndPaymentsRouter } from './tasksAndPayments.ts';

function makeToken(sub: string, role: 'Super Admin' | 'Agency Admin' | 'Employee', agencyId: string | null) {
  return jwt.sign({ sub, email: `${sub}@test.com`, role, name: sub, agencyId }, JWT_SECRET, { expiresIn: '1h' });
}

async function apiReq(
  baseUrl: string,
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; body: Record<string, any>; text: string; buffer: Buffer }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const ab = await res.arrayBuffer();
  const buffer = Buffer.from(ab);
  const text = buffer.toString('utf8');
  let json: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  } catch {
    // binary or plain text
  }
  return { status: res.status, body: json, text, buffer };
}

describe('ANV-Aligned CollectIQ Upgrade Acceptance Suite', () => {
  let server: http.Server;
  let baseUrl: string;
  let placeCallSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    const nowIso = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-1',
        agencyName: 'Alpha Recovery',
        contactEmail: 'alpha@test.com',
        contactPhone: '+919800000001',
        maxSeats: 20,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'ag-2',
        agencyName: 'Beta Recovery',
        contactEmail: 'beta@test.com',
        contactPhone: '+919800000002',
        maxSeats: 20,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.subscriptionPlans = [
      {
        id: 'plan-std',
        planName: 'Standard Per-Seat',
        monthlyPrice: 10000,
        maxEmployeeSeats: 10,
        includedCallingDids: 2,
        includedVoiceCredits: 1000,
        featuresJson: [],
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.agencySubscriptions = [
      {
        id: 'sub-1',
        agencyId: 'ag-1',
        planId: 'plan-std',
        billingCycle: 'monthly',
        customPrice: 10000,
        customMaxSeats: 10,
        startDate: nowIso.slice(0, 10),
        endDate: '2027-12-31',
        creditsAllocated: 1000,
        creditsUsed: 0,
        paymentStatus: 'paid',
        subscriptionStatus: 'active',
        updatedBy: 'usr-0',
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
        name: 'Emp One',
        email: 'e1@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'E1',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-e2',
        agencyId: 'ag-1',
        name: 'Emp Two',
        email: 'e2@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'E2',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-e3',
        agencyId: 'ag-1',
        name: 'Emp Three',
        email: 'e3@test.com',
        passwordHash: 'x',
        role: 'Employee',
        status: 'Available',
        team: 'Team A',
        avatarInitials: 'E3',
        active: true,
        lastLogin: nowIso,
      },
      {
        id: 'usr-b1',
        agencyId: 'ag-2',
        name: 'Beta Admin',
        email: 'b1@test.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Management',
        avatarInitials: 'BA',
        active: true,
        lastLogin: nowIso,
      },
    ];
    mockDb.agents = [
      { id: 'usr-e1', agencyId: 'ag-1', name: 'Emp One', team: 'Team A', status: 'Available', callsHandled: 0, ptpCount: 0, cbkCount: 0, collectedAmount: 0, conversionRate: 0, avgHandleTimeSec: 0 },
      { id: 'usr-e2', agencyId: 'ag-1', name: 'Emp Two', team: 'Team A', status: 'Available', callsHandled: 0, ptpCount: 0, cbkCount: 0, collectedAmount: 0, conversionRate: 0, avgHandleTimeSec: 0 },
      { id: 'usr-e3', agencyId: 'ag-1', name: 'Emp Three', team: 'Team A', status: 'Available', callsHandled: 0, ptpCount: 0, cbkCount: 0, collectedAmount: 0, conversionRate: 0, avgHandleTimeSec: 0 },
    ];
    mockDb.portfolios = [
      {
        id: 'pf-1',
        agencyId: 'ag-1',
        name: 'Alpha Flow',
        code: 'AF',
        productType: 'PL',
        bucket: 'B1',
        minOverdueAmount: 0,
        maxOverdueAmount: 100000,
        minLoanAmount: 0,
        maxLoanAmount: 100000,
        allocationFrom: '2026-01-01',
        allocationTo: '2027-12-31',
        status: 'Active',
        createdBy: 'usr-a1',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.accounts = [
      {
        id: 'acc-1',
        agencyId: 'ag-1',
        portfolioId: 'pf-1',
        accountNumber: 'LN-0001',
        customerName: 'Ramesh Kumar',
        crNumber: 'CR1',
        phone: '+919811110001',
        altPhone: '',
        email: 'ramesh@test.com',
        address: 'Pune',
        city: 'Pune',
        source: 'Excel',
        campaign: 'Alpha Flow',
        group: 'G1',
        bucket: 'B1',
        tcl: 'T1',
        fosId: '',
        fosName: '',
        agentId: 'usr-e1',
        agentName: 'Emp One',
        principalAmount: 1000,
        overdueAmount: 1000,
        ptpAmount: 0,
        dpd: 35,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        lastContactedAt: nowIso,
        nextFollowUpAt: nowIso,
        status: 'Active',
      },
    ];
    mockDb.followUpTasks = [];
    mockDb.payments = [];
    mockDb.paymentBatches = [];
    mockDb.paymentReversals = [];
    mockDb.history = [];
    mockDb.auditLogs = [];
    mockDb.dpCodes = [];
    mockDb.autoDialQueues = [];
    mockDb.scheduledShuffleJobs = [];
    mockDb.employeeInvoices = [];
    mockDb.callbackReminders = [];
    mockDb.screenShareSessions = [];
    mockDb.batchAllocationHistory = [];
    mockDb.dataVisibilityRules = [
      { id: 'dv-1', roleOrUser: 'Agent', portfolioId: null, fieldName: 'mobile', visibility: 'mask' },
    ];
    telephonyStore.calls = [];
    telephonyStore.rawWebhookEvents = [];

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
        maskedTo: input.to,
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
    app.use(express.json({ limit: '10mb' }));
    app.use('/api', createTasksAndPaymentsRouter());
    app.use('/api', createReportsAndHistoryRouter());
    app.use('/api', createInvoicesBillingRouter());
    app.use('/api', createAutoDialAndRemindersRouter(mockProvider, ioMock));
    app.use('/api/portfolio-settings', createPortfolioSettingsRouter(ioMock));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('1) Enforces Tasks RBAC: employee submits CBK & PTP, admin reads read-only & write denied (403), others isolated', async () => {
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');
    const e2Token = makeToken('usr-e2', 'Employee', 'ag-1');
    const a1Token = makeToken('usr-a1', 'Agency Admin', 'ag-1');
    const b1Token = makeToken('usr-b1', 'Agency Admin', 'ag-2');

    const cbk = await apiReq(baseUrl, 'POST', '/api/tasks/followups', e1Token, {
      taskType: 'CBK',
      accountId: 'acc-1',
      dpCode: 'CBK',
      dueDate: '2026-12-20',
      dueTime: '14:30',
      remarks: 'Customer asked for afternoon callback',
      idempotencyKey: 'cbk-1',
    });
    expect(cbk.status).toBe(201);

    const ptp = await apiReq(baseUrl, 'POST', '/api/tasks/followups', e1Token, {
      taskType: 'PTP',
      accountId: 'acc-1',
      dpCode: 'PTP',
      dueDate: '2026-12-22',
      promisedAmount: 500,
      remarks: 'Promised ₹500 via UPI',
      idempotencyKey: 'ptp-1',
    });
    expect(ptp.status).toBe(201);

    // Admin sees both read-only
    const adminList = await apiReq(baseUrl, 'GET', '/api/tasks/followups?type=CBK', a1Token);
    expect(adminList.status).toBe(200);
    expect(adminList.body.tasks).toHaveLength(1);
    expect(adminList.body.canMutate).toBe(false);

    // Admin write denied
    const adminWrite = await apiReq(baseUrl, 'PATCH', `/api/tasks/followups/${cbk.body.task.id}`, a1Token, {
      status: 'Completed',
    });
    expect(adminWrite.status).toBe(403);

    // Different employee & other agency isolated
    const e2List = await apiReq(baseUrl, 'GET', '/api/tasks/followups?type=CBK', e2Token);
    expect(e2List.body.tasks).toHaveLength(0);
    const b1List = await apiReq(baseUrl, 'GET', '/api/tasks/followups?type=CBK', b1Token);
    expect(b1List.body.tasks).toHaveLength(0);
  });

  it('2) Handles partial payment ₹400 -> edit ₹500 -> reversal restores ₹1,000, idempotent retries, and PTP updates', async () => {
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');
    const a1Token = makeToken('usr-a1', 'Agency Admin', 'ag-1');

    await apiReq(baseUrl, 'POST', '/api/tasks/followups', e1Token, {
      taskType: 'PTP',
      accountId: 'acc-1',
      dpCode: 'PTP',
      dueDate: '2026-12-25',
      promisedAmount: 500,
      remarks: 'PTP 500',
    });

    const p1 = await apiReq(baseUrl, 'POST', '/api/payments/record', e1Token, {
      accountNumber: 'LN-0001',
      amount: 400,
      mode: 'UPI',
      idempotencyKey: 'idem-pay-400',
    });
    expect(p1.status).toBe(201);
    expect(p1.body.remainingBalance).toBe(600);

    // Retry with same idempotencyKey -> deduplicated, balance remains 600
    const p1Retry = await apiReq(baseUrl, 'POST', '/api/payments/record', e1Token, {
      accountNumber: 'LN-0001',
      amount: 400,
      mode: 'UPI',
      idempotencyKey: 'idem-pay-400',
    });
    expect(p1Retry.status).toBe(200);
    expect(p1Retry.body.deduplicated).toBe(true);
    expect(mockDb.accounts[0].overdueAmount).toBe(600);

    // Correct to ₹500 -> balance 500 and PTP completed
    const edit = await apiReq(baseUrl, 'PATCH', `/api/payments/${p1.body.payment.id}`, a1Token, {
      amount: 500,
      reason: 'Bank SMS confirmed 500',
    });
    expect(edit.status).toBe(200);
    expect(edit.body.remainingBalance).toBe(500);
    expect(mockDb.followUpTasks[0].status).toBe('Completed');

    // Reverse -> restores ₹1000 and removes from Paid Accounts
    const rev = await apiReq(baseUrl, 'POST', `/api/payments/${p1.body.payment.id}/reverse`, a1Token, {
      reason: 'Cheque bounced',
    });
    expect(rev.status).toBe(200);
    expect(rev.body.remainingBalance).toBe(1000);

    const paidList = await apiReq(baseUrl, 'GET', '/api/payments/paid-accounts', a1Token);
    expect(paidList.body.payments).toHaveLength(0);
  });

  it('3) Opens all 9 reports and 17 history views, plus exact pagination & CSV/XLSX export counts (23 rows)', async () => {
    const a1Token = makeToken('usr-a1', 'Agency Admin', 'ag-1');
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');

    for (const rt of REPORT_TYPES) {
      const r = await apiReq(baseUrl, 'GET', `/api/reports/v2?type=${rt}`, a1Token);
      expect(r.status).toBe(200);
      const empR = await apiReq(baseUrl, 'GET', `/api/reports/v2?type=${rt}&staffId=usr-e2`, e1Token);
      expect(empR.status).toBe(200);
    }

    for (const hv of HISTORY_VIEWS) {
      const h = await apiReq(baseUrl, 'GET', `/api/history/v2?view=${hv.key}`, a1Token);
      expect(h.status).toBe(200);
    }

    // Populate 23 history rows
    mockDb.history = Array.from({ length: 23 }).map((_, i) => ({
      id: `his-${i}`,
      agencyId: 'ag-1',
      accountNumber: `LN-${1000 + i}`,
      customerName: `Cust ${i}`,
      actor: 'Emp One',
      type: 'Call' as const,
      summary: `Call #${i + 1}`,
      timestamp: `2026-12-17T10:${String(i).padStart(2, '0')}:00.000Z`,
    }));

    const p2Csv = await apiReq(baseUrl, 'GET', '/api/history/v2/export?view=01_log_history&page=2&pageSize=10&scope=page&format=csv', a1Token);
    expect(p2Csv.text.trim().split(/\r?\n/).length - 1).toBe(10);

    const p3Csv = await apiReq(baseUrl, 'GET', '/api/history/v2/export?view=01_log_history&page=3&pageSize=10&scope=page&format=csv', a1Token);
    expect(p3Csv.text.trim().split(/\r?\n/).length - 1).toBe(3);

    const allXlsx = await apiReq(baseUrl, 'GET', '/api/history/v2/export?view=01_log_history&page=1&pageSize=10&scope=all&format=xlsx', a1Token);
    const wb = XLSX.read(allXlsx.buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
    expect(rows).toHaveLength(23);
  });

  it('4) Auto Dial: Break after 2, Resume starts 3, Stop blocks 4 & 5, and full 5-call sequence never dials 6th', async () => {
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');
    mockDb.accounts = Array.from({ length: 5 }).map((_, i) => ({
      ...mockDb.accounts[0],
      id: `ad-acc-${i + 1}`,
      accountNumber: `AD-00${i + 1}`,
      phone: `+91981111001${i}`,
    }));

    const ids = mockDb.accounts.map((a) => a.id);
    const start = await apiReq(baseUrl, 'POST', '/api/smart-ob/auto-dial/start', e1Token, { accountIds: ids });
    expect(start.status).toBe(201);
    const qid = start.body.queue.id;

    // Advance to 2, then Break
    await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid}/next`, e1Token, { outcome: 'completed' });
    await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid}/break`, e1Token);
    const blockedNext = await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid}/next`, e1Token, { outcome: 'completed' });
    expect(blockedNext.body.paused).toBe(true);
    expect(placeCallSpy).toHaveBeenCalledTimes(2);

    // Resume starts 3, then Stop blocks 4 & 5
    const resumed = await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid}/resume`, e1Token);
    expect(resumed.body.queue.currentIndex).toBe(2);
    expect(placeCallSpy).toHaveBeenCalledTimes(3);

    await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid}/stop`, e1Token);
    expect(placeCallSpy).toHaveBeenCalledTimes(3);

    // Separate full 5-call completion with no 6th call
    placeCallSpy.mockClear();
    const s2 = await apiReq(baseUrl, 'POST', '/api/smart-ob/auto-dial/start', e1Token, { accountIds: ids });
    const qid2 = s2.body.queue.id;
    for (let i = 0; i < 5; i += 1) {
      await apiReq(baseUrl, 'POST', `/api/smart-ob/auto-dial/${qid2}/next`, e1Token, { outcome: 'completed' });
    }
    expect(placeCallSpy).toHaveBeenCalledTimes(5);
  });

  it('5 & 6) Workbook parse preserves leading zeros; DP Code & AgencyAdmin-only Shuffle/Transfer + 11-account 4/4/3 split', async () => {
    const saToken = makeToken('usr-0', 'Super Admin', null);
    const a1Token = makeToken('usr-a1', 'Agency Admin', 'ag-1');
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');

    // Workbook parse preserving leading zeros
    const ws = XLSX.utils.aoa_to_sheet([
      ['Loan ID', 'Customer Name', 'Mobile'],
      ['0012345', 'Test User', '09811112233'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const b64 = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })).toString('base64');
    const parseRes = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/parse-workbook', a1Token, {
      fileBase64: b64,
    });
    expect(parseRes.status).toBe(200);
    expect(parseRes.body.rows[0]['Loan ID']).toBe('0012345');

    // DP Code permissions: SA creates, Agency Admin renames only, SA cannot Shuffle/Transfer
    const dpCreate = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/dp-codes', saToken, {
      code: 'PTP1',
      label: 'Promise To Pay',
      category: 'PTP',
    });
    expect(dpCreate.status).toBe(201);
    const dpAgencyCreateDenied = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/dp-codes', a1Token, {
      code: 'BYPASS',
      label: 'Bypass',
      category: 'PTP',
    });
    expect(dpAgencyCreateDenied.status).toBe(403);
    const dpRename = await apiReq(baseUrl, 'PATCH', `/api/portfolio-settings/dp-codes/${dpCreate.body.dpCode.id}`, a1Token, {
      label: 'Promise Confirmed',
    });
    expect(dpRename.status).toBe(200);

    // 11 unallocated accounts -> 3 employees -> 4, 4, 3
    mockDb.accounts = Array.from({ length: 11 }).map((_, i) => ({
      ...mockDb.accounts[0],
      id: `ra-${i + 1}`,
      accountNumber: `RA-${i + 1}`,
      agentId: '',
      agentName: '',
    }));
    const allocRes = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/random-allocation', a1Token, {
      portfolioId: 'pf-1',
      agentIds: ['usr-e1', 'usr-e2', 'usr-e3'],
      mode: 'equal',
    });
    expect(allocRes.status).toBe(201);
    const counts = (allocRes.body.preview as Array<{ count: number }>).map((p) => p.count).sort((a, b) => b - a);
    expect(counts).toEqual([4, 4, 3]);

    // Super Admin & Employee denied Shuffle and Transfer
    const saShuffle = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/shuffle', saToken, { portfolioId: 'pf-1' });
    expect(saShuffle.status).toBe(403);
    const empTransfer = await apiReq(baseUrl, 'POST', '/api/portfolio-settings/transfer', e1Token, { targetAgentId: 'usr-e2' });
    expect(empTransfer.status).toBe(403);
  });

  it('7, 8, 9 & 10) Billing idempotency/retry, employee-only reminders, screen share isolation, and snapshot persistence', async () => {
    const a1Token = makeToken('usr-a1', 'Agency Admin', 'ag-1');
    const b1Token = makeToken('usr-b1', 'Agency Admin', 'ag-2');
    const e1Token = makeToken('usr-e1', 'Employee', 'ag-1');
    const e2Token = makeToken('usr-e2', 'Employee', 'ag-1');

    // 7. Billing failure & paid-pending-activation retry
    const invFail = await apiReq(baseUrl, 'POST', '/api/admin/employees/onboard-with-invoice', a1Token, {
      onboardingKey: 'key-fail',
      name: 'New Emp',
      email: 'newemp@test.com',
      paymentMethod: 'UPI',
      paymentConfirmed: true,
      simulateInvoiceFail: true,
    });
    expect(invFail.status).toBe(502);

    const provFail = await apiReq(baseUrl, 'POST', '/api/admin/employees/onboard-with-invoice', a1Token, {
      onboardingKey: 'key-prov',
      name: 'New Emp',
      email: 'newemp@test.com',
      paymentMethod: 'UPI',
      paymentConfirmed: true,
      paymentRef: 'UPI-999',
      simulateProvisionFail: true,
    });
    expect(provFail.status).toBe(500);
    expect(provFail.body.invoice.status).toBe('paid_pending_activation');

    const retry = await apiReq(baseUrl, 'POST', `/api/admin/invoices/${provFail.body.invoice.id}/retry-provision`, a1Token);
    expect(retry.status).toBe(201);
    expect(retry.body.invoice.status).toBe('paid');
    expect(mockDb.employeeInvoices.filter((i) => i.onboardingKey === 'key-prov')).toHaveLength(1);

    // 8. Employee-only callback reminders
    await apiReq(baseUrl, 'POST', '/api/tasks/followups', e1Token, {
      taskType: 'CBK',
      accountId: 'acc-1',
      dpCode: 'CBK',
      dueDate: '2026-12-17',
      dueTime: '12:00',
      remarks: 'CBK test',
    });
    const remE1 = await apiReq(baseUrl, 'GET', '/api/reminders/my?nowIso=2026-12-17T06:20:00.000Z', e1Token);
    expect(remE1.body.reminders).toHaveLength(1);
    const remE2 = await apiReq(baseUrl, 'GET', '/api/reminders/my?nowIso=2026-12-17T06:20:00.000Z', e2Token);
    expect(remE2.body.reminders).toHaveLength(0);

    // 9. Screen sharing cross-agency denial
    const scrInvite = await apiReq(baseUrl, 'POST', '/api/screen-share/invite', e1Token, { accountNumber: 'LN-0001' });
    expect(scrInvite.status).toBe(201);
    const crossJoin = await apiReq(baseUrl, 'POST', `/api/screen-share/${scrInvite.body.session.id}/accept`, b1Token);
    expect(crossJoin.status).toBe(403);

    // 10. Persistence round-trip
    const snap = snapshotDatabase();
    mockDb.employeeInvoices = [];
    mockDb.followUpTasks = [];
    applySnapshotToMemory(snap);
    expect(mockDb.employeeInvoices.length).toBeGreaterThanOrEqual(1);
    expect(mockDb.followUpTasks.length).toBeGreaterThanOrEqual(1);
  });
});
