import http from 'http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { applySnapshotToMemory, snapshotDatabase } from '../data/persistence.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import { createAgencyVoiceCallingRouter } from '../routes/agencyVoiceCalling.ts';
import { createTelephonyRouter } from './routes.ts';
import { TelephonyProvider } from './provider.ts';
import { telephonyStore } from './store.ts';
import {
  computeAgencyRouteCostComparison,
  resolveVoiceRouteAndIdentity,
  upsertVoiceCostLedgerEntry,
} from './voiceRoutingService.ts';

function makeToken(sub: string, role: 'Super Admin' | 'Agency Admin' | 'Employee', agencyId: string | null) {
  return jwt.sign(
    { sub, username: sub, role, name: sub, agencyId },
    JWT_SECRET,
    { expiresIn: '1h' },
  );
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

describe('Voice Calling Governance, Routing & Cost Tracking', () => {
  let server: http.Server;
  let baseUrl: string;
  let placeCallSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    delete process.env.JIO_SIP_TRUNK_HOST;
    delete process.env.JIO_SIP_TRUNK_ID;
    delete process.env.JIO_SIP_AUTH_USERNAME;
    delete process.env.JIO_SIP_AUTH_PASSWORD;
    delete process.env.JIO_MEDIA_GATEWAY_URL;
    delete process.env.VOICE_CONTROLLED_TEST_NUMBER;
    process.env.NODE_ENV = 'test';

    const nowIso = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-1',
        agencyName: 'Alpha Recovery',
        registrationNumber: 'ALPHA',
        contactEmail: 'alpha@example.com',
        contactPhone: '+919800000001',
        maxSeats: 10,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'ag-2',
        agencyName: 'Beta Recovery',
        registrationNumber: 'BETA',
        contactEmail: 'beta@example.com',
        contactPhone: '+919800000002',
        maxSeats: 10,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.users = [
      {
        id: 'usr-0',
        email: 'superadmin@example.com',
        name: 'Super Admin',
        role: 'Super Admin',
        agencyId: null,
        team: 'Platform',
        avatarInitials: 'SA',
        lastLogin: nowIso,
        status: 'Available',
        active: true,
        passwordHash: 'x',
      },
      {
        id: 'usr-ag1',
        email: 'ag1admin@example.com',
        name: 'Alpha Admin',
        role: 'Agency Admin',
        agencyId: 'ag-1',
        team: 'Management',
        avatarInitials: 'AA',
        lastLogin: nowIso,
        status: 'Available',
        active: true,
        passwordHash: 'x',
      },
      {
        id: 'usr-emp1',
        email: 'emp1@example.com',
        name: 'Emp One',
        role: 'Employee',
        agencyId: 'ag-1',
        team: 'Collections',
        avatarInitials: 'EO',
        lastLogin: nowIso,
        status: 'Available',
        active: true,
        passwordHash: 'x',
      },
    ];
    mockDb.assignedNumbers = [
      {
        id: 'did-1',
        agencyId: 'ag-1',
        assignedUserId: 'usr-ag1',
        phoneNumber: '+918064272029',
        status: 'active',
        assignedBy: 'usr-0',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.agencyVoiceConfigs = [];
    mockDb.voiceControlledTests = [];
    mockDb.voiceCostLedger = [];
    mockDb.auditLogs = [];
    telephonyStore.calls = [];
    telephonyStore.numbers = [
      {
        id: 'num-1',
        number: '+918064272029',
        label: 'Alpha VoBiz DID',
        applicationId: 'app-1',
        active: true,
        status: 'active',
      },
    ];

    placeCallSpy = vi.fn(async (input) => {
      const uuid = `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const rec = {
        id: uuid,
        callUuid: uuid,
        internalCallId: uuid,
        providerCallId: `vobiz-${uuid}`,
        vobizCallUuid: `vobiz-${uuid}`,
        direction: 'outbound' as const,
        from: input.from,
        to: input.to,
        maskedFrom: input.from,
        maskedTo: input.to,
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
    app.use('/api', createAgencyVoiceCallingRouter(mockProvider));
    app.use('/api/telephony', createTelephonyRouter(mockProvider, ioMock));

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('enforces Super Admin RBAC on agency voice calling endpoints', async () => {
    const agAdminToken = makeToken('usr-ag1', 'Agency Admin', 'ag-1');
    const empToken = makeToken('usr-emp1', 'Employee', 'ag-1');
    const superToken = makeToken('usr-0', 'Super Admin', null);

    const r1 = await apiReq(baseUrl, 'GET', '/api/superadmin/agencies/ag-1/voice-calling', agAdminToken);
    expect(r1.status).toBe(403);

    const r2 = await apiReq(baseUrl, 'PUT', '/api/superadmin/agencies/ag-1/voice-calling', empToken, {
      callbackNumber: '+919876543210',
    });
    expect(r2.status).toBe(403);

    const r3 = await apiReq(baseUrl, 'GET', '/api/superadmin/agencies/ag-1/voice-calling', superToken);
    expect(r3.status).toBe(200);
    expect(r3.body.config.providerRoute).toBe('vobiz');
    expect(r3.body.config.outboundCallerId).toBe('+918064272029');
    expect(r3.body.routeReadiness.jiobusiness_sip.status).toBe('pending_provider_setup');
    expect(r3.body.testTargetConfigured).toBe(true);
    expect(r3.body.testTargetMasked).toContain('8708');
  });

  it('keeps callback number separate from outbound caller ID and rejects unapproved spoofing', async () => {
    const superToken = makeToken('usr-0', 'Super Admin', null);

    const saveRes = await apiReq(baseUrl, 'PUT', '/api/superadmin/agencies/ag-1/voice-calling', superToken, {
      callbackNumber: '+919876543210',
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.config.callbackNumber).toBe('+919876543210');
    expect(saveRes.body.config.outboundCallerId).toBe('+918064272029');

    const spoofRes = await apiReq(baseUrl, 'PUT', '/api/superadmin/agencies/ag-1/voice-calling', superToken, {
      outboundCallerId: '+919876543210',
      carrierApprovalDocRef: null,
    });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.code).toBe('CARRIER_APPROVAL_REQUIRED');

    const decision = resolveVoiceRouteAndIdentity({
      agencyId: 'ag-1',
      requestedCallerId: '+919876543210',
      callPurpose: 'collections',
    });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('CALLBACK_CANNOT_OVERRIDE_CALLER_ID');
  });

  it('blocks unconfigured JioBusiness SIP route with pending_provider_setup and never silently falls back', () => {
    const decision = resolveVoiceRouteAndIdentity({
      agencyId: 'ag-1',
      requestedRoute: 'jiobusiness_sip',
      callPurpose: 'collections',
    });
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe('ROUTE_NOT_CONFIGURED');
    expect(decision.reason).toContain('pending_provider_setup');
  });

  it('enforces lender approved route and 1600-series requirement', async () => {
    const superToken = makeToken('usr-0', 'Super Admin', null);
    await apiReq(baseUrl, 'PUT', '/api/superadmin/agencies/ag-1/voice-calling', superToken, {
      lenderPolicies: [
        {
          lenderId: 'lender-rbi-1',
          lenderName: 'Regulated Bank',
          require1600Series: true,
          approvedRoute: 'vobiz',
          approvedCallPurposes: ['regulated_1600'],
          approvedCallerIds: ['+918064272029'],
          transferAllowed: false,
        },
      ],
    });

    const badSeries = resolveVoiceRouteAndIdentity({
      agencyId: 'ag-1',
      lenderId: 'lender-rbi-1',
      callPurpose: 'regulated_1600',
      requestedRoute: 'vobiz',
      requestedCallerId: '+918064272029',
    });
    expect(badSeries.allowed).toBe(false);
    expect(badSeries.code).toBe('SERIES_1600_REQUIRED');
  });

  it('deduplicates outbound calls by idempotencyKey to prevent duplicate dialing on retry', async () => {
    const agAdminToken = makeToken('usr-ag1', 'Agency Admin', 'ag-1');
    const payload = {
      to: '+919811112233',
      from: '+918064272029',
      idempotencyKey: 'job-batch-42-row-1',
      sipRegistered: true,
      micGranted: true,
    };

    const first = await apiReq(baseUrl, 'POST', '/api/telephony/calls/outbound', agAdminToken, payload);
    expect(first.status).toBe(201);

    const second = await apiReq(baseUrl, 'POST', '/api/telephony/calls/outbound', agAdminToken, payload);
    expect(second.status).toBe(200);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.call.callUuid).toBe(first.body.call.callUuid);
    expect(placeCallSpy).toHaveBeenCalledTimes(1);
  });

  it('supports callback OTP verification, controlled test call, and caller ID activation', async () => {
    const superToken = makeToken('usr-0', 'Super Admin', null);
    process.env.VOICE_CONTROLLED_TEST_NUMBER = '+919900001122';

    await apiReq(baseUrl, 'PUT', '/api/superadmin/agencies/ag-1/voice-calling', superToken, {
      callbackNumber: '+919876543210',
    });

    const otpSend = await apiReq(
      baseUrl,
      'POST',
      '/api/superadmin/agencies/ag-1/voice-calling/verify-callback',
      superToken,
      { mode: 'otp_send' },
    );
    expect(otpSend.status).toBe(200);
    expect(otpSend.body.devOtpPreview).toMatch(/^\d{6}$/);

    const otpConfirm = await apiReq(
      baseUrl,
      'POST',
      '/api/superadmin/agencies/ag-1/voice-calling/verify-callback',
      superToken,
      { mode: 'otp_confirm', otpCode: otpSend.body.devOtpPreview },
    );
    expect(otpConfirm.status).toBe(200);
    expect(otpConfirm.body.config.callbackVerificationStatus).toBe('verified_otp');

    const testCall = await apiReq(
      baseUrl,
      'POST',
      '/api/superadmin/agencies/ag-1/voice-calling/controlled-test',
      superToken,
    );
    expect(testCall.status).toBe(201);

    const activate = await apiReq(
      baseUrl,
      'POST',
      '/api/superadmin/agencies/ag-1/voice-calling/confirm-test-caller-id',
      superToken,
      {
        testCallId: testCall.body.testCall.id,
        displayedCallerId: '+918064272029',
      },
    );
    expect(activate.status).toBe(200);
    expect(activate.body.config.outboundIdentityState).toBe('active');
    expect(activate.body.testCall.status).toBe('confirmed');
  });

  it('aggregates route cost comparison and preserves VoBiz state across additive snapshot migration', () => {
    upsertVoiceCostLedgerEntry({
      callAttemptId: 'att-1',
      callUuid: 'c-1',
      agencyId: 'ag-1',
      providerRoute: 'vobiz',
      legType: 'outbound_ai',
      status: 'completed',
      startedAt: new Date().toISOString(),
      connectedSeconds: 120,
      billedSeconds: 120,
      telecomCostInr: 2.4,
      aiVoiceCostInr: 3.6,
      costSource: 'provider_actual',
    });

    const summary = computeAgencyRouteCostComparison('ag-1');
    const vobiz = summary.find((s) => s.providerRoute === 'vobiz');
    expect(vobiz?.totalCalls).toBe(1);
    expect(vobiz?.totalCostInr).toBe(6);
    expect(vobiz?.costPerConnectedAiMinuteInr).toBe(3);
    expect(vobiz?.costSource).toBe('provider_actual');

    const snap = snapshotDatabase();
    mockDb.agencyVoiceConfigs = [];
    mockDb.voiceCostLedger = [];
    applySnapshotToMemory(snap);

    expect(mockDb.assignedNumbers).toHaveLength(1);
    expect(mockDb.voiceCostLedger).toHaveLength(1);
  });
});
