import { describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb';
import { maskPhoneNumber, normalizeToE164 } from './phone';
import { buildInboundAnswerXml, runPreCallChecks } from './routing';
import { telephonyStore } from './store';

describe('telephony utilities', () => {
  it('normalizes Indian and E.164 phone numbers', () => {
    expect(normalizeToE164('9820112233')).toBe('+919820112233');
    expect(normalizeToE164('09820112233')).toBe('+919820112233');
    expect(normalizeToE164('+919820112233')).toBe('+919820112233');
    expect(normalizeToE164('123')).toBeNull();
  });

  it('masks phone numbers except last 4 digits', () => {
    expect(maskPhoneNumber('+919820112233')).toBe('+91 ••••• 2233');
  });

  it('blocks DND numbers and non-Available agent status in pre-call checks', () => {
    telephonyStore.dndList.add('+919999990001');
    const dndResult = runPreCallChecks({
      phone: '+919999990001',
      agentStatus: 'Available',
      sipRegistered: true,
      micGranted: true,
      now: new Date('2026-12-04T06:00:00.000Z'), // 11:30 IST
    });
    expect(dndResult.allowed).toBe(false);
    expect(dndResult.reason).toContain('DND');

    const statusResult = runPreCallChecks({
      phone: '9820112233',
      agentStatus: 'Break',
      sipRegistered: true,
      micGranted: true,
      now: new Date('2026-12-04T06:00:00.000Z'),
    });
    expect(statusResult.allowed).toBe(false);
    expect(statusResult.reason).toContain('Break');
  });

  it('builds VobizXML with Dial User during business hours and Record after hours', () => {
    telephonyStore.endpoints.push({
      id: 'ep-test-1',
      endpointId: 'test-ep-1',
      username: 'agent_test',
      password: 'encrypted',
      sipUri: 'sip:agent_test@registrar.vobiz.ai',
      agentId: 'usr-test',
      agentName: 'Test Agent',
      registered: true,
      lastRegisteredAt: new Date().toISOString(),
    });
    const duringHours = buildInboundAnswerXml({
      from: '+919820112233',
      to: telephonyStore.numbers[0].number,
      callUuid: 'test-uuid-1',
      now: new Date('2026-12-04T06:00:00.000Z'), // 11:30 IST
    });
    expect(duringHours.xml).toContain('<Dial');
    expect(duringHours.xml).toContain('<User>sip:');
    telephonyStore.endpoints.pop();

    const afterHours = buildInboundAnswerXml({
      from: '+919820112233',
      to: telephonyStore.numbers[0].number,
      callUuid: 'test-uuid-2',
      now: new Date('2026-12-04T17:30:00.000Z'), // 23:00 IST
    });
    expect(afterHours.routedTo).toBe('after-hours-voicemail');
    expect(afterHours.xml).toContain('<Record');
  });

  it('derives Indian telecom region from E.164 prefixes cleanly', async () => {
    const { deriveRegionFromE164 } = await import('./provider');
    expect(deriveRegionFromE164('+918064272029')).toBe('Karnataka');
    expect(deriveRegionFromE164('+917965862088')).toBe('Gujarat');
    expect(deriveRegionFromE164('+912240001122')).toBe('Maharashtra');
  });

  it('returns VobizXML recordSession + Dial on outbound answer webhook and prevents duplicate hangup state mutations', async () => {
    const express = (await import('express')).default;
    const { createVobizWebhookRouter } = await import('./webhooks');
    const fakeIo = { emit: () => true } as unknown as import('socket.io').Server;

    const app = express();
    app.use('/webhooks/vobiz', createVobizWebhookRouter(fakeIo));
    const srv = app.listen(0);
    const port = (srv.address() as import('net').AddressInfo).port;

    try {
      const answerRes = await fetch(`http://127.0.0.1:${port}/webhooks/vobiz/answer?dir=outbound&source=webrtc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          CallUUID: 'vbz-unit-1',
          From: 'sip:solvancesa01@registrar.vobiz.ai',
          To: '+919096878708',
          'X-VH-CallerId': '+918064272029',
        }),
      });
      expect(answerRes.status).toBe(200);
      const xml = await answerRes.text();
      expect(xml).toContain('recordSession="true"');
      expect(xml).toContain('callerId="+918064272029"');
      expect(xml).toContain('<Number>+919096878708</Number>');

      await new Promise((r) => setTimeout(r, 80));
      const created = telephonyStore.calls.find((c) => c.vobizCallUuid === 'vbz-unit-1');
      expect(created?.answeredAt).toBeUndefined();
      expect(created?.status).toBe('ringing');

      // Hangup without answering -> must be no_answer with 0s, never completed
      const h1 = await fetch(`http://127.0.0.1:${port}/webhooks/vobiz/hangup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ CallUUID: 'vbz-unit-1', Billsec: 0, HangupCause: 'NO_ANSWER' }),
      });
      expect(h1.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));
      expect(created?.status).toBe('no_answer');
      expect(created?.talkSeconds).toBe(0);
      expect(created?.disposition).toBeUndefined();
    } finally {
      telephonyStore.calls = telephonyStore.calls.filter((c) => c.vobizCallUuid !== 'vbz-unit-1');
      srv.close();
    }
  });

  it('normalizes 10-digit Indian mobiles, landlines, 0-prefix, spaced inputs, and rejects emergency codes', () => {
    expect(normalizeToE164('90968-78708')).toBe('+919096878708');
    expect(normalizeToE164('022 4000 1122')).toBe('+912240001122');
    expect(normalizeToE164('8064272029')).toBe('+918064272029');
    expect(normalizeToE164('0000000000')).toBeNull();
    expect(normalizeToE164('112')).toBeNull();

    const emerg = runPreCallChecks({ phone: '112', userRole: 'Super Admin', dryRun: true });
    expect(emerg.allowed).toBe(false);
    expect(emerg.code).toBe('EMERGENCY_NUMBER');

    const emergPrefix = runPreCallChecks({ phone: '+91100', userRole: 'Super Admin', dryRun: true });
    expect(emergPrefix.allowed).toBe(false);
    expect(emergPrefix.code).toBe('EMERGENCY_NUMBER');
  });

  it('allows Super Admin unrestricted dialing in LIVE mode and enforces testAllowList only when TEST mode is enabled', () => {
    const prevMode = telephonyStore.compliance.dialMode;
    const prevAllow = [...telephonyStore.compliance.testAllowList];
    try {
      telephonyStore.compliance.dialMode = 'live';
      const liveCheck = runPreCallChecks({
        phone: '9096878708',
        userRole: 'Super Admin',
        agentStatus: 'Available',
        dryRun: true,
      });
      expect(liveCheck.allowed).toBe(true);
      expect(liveCheck.e164).toBe('+919096878708');

      telephonyStore.compliance.dialMode = 'test';
      telephonyStore.compliance.testAllowList = ['+919988776655'];
      const blockedTest = runPreCallChecks({
        phone: '9096878708',
        userRole: 'Super Admin',
        dryRun: true,
      });
      expect(blockedTest.allowed).toBe(false);
      expect(blockedTest.code).toBe('TEST_MODE_BLOCKED');

      const allowedTest = runPreCallChecks({
        phone: '+919988776655',
        userRole: 'Super Admin',
        dryRun: true,
      });
      expect(allowedTest.allowed).toBe(true);
    } finally {
      telephonyStore.compliance.dialMode = prevMode;
      telephonyStore.compliance.testAllowList = prevAllow;
    }
  });

  it('enforces role allocation permissions for Employee vs freeDial and supports DNC override reason', () => {
    const prevEmpPolicy = { ...telephonyStore.compliance.roleDialPolicy.Employee };
    const prevAccountsLen = mockDb.accounts.length;
    telephonyStore.dndList.add('+919820119988');
    try {
      mockDb.accounts.push({
        id: 'acc-alloc-1',
        accountNumber: 'AC-ALLOC-1',
        customerName: 'Allocated Customer',
        crNumber: 'CR-ALLOC-1',
        phone: '+919820117766',
        altPhone: '+919820117766',
        email: 'alloc@test.invalid',
        address: 'Mumbai',
        city: 'Mumbai',
        source: 'Test',
        campaign: 'Test',
        group: 'A',
        bucket: 'B1',
        tcl: 'T1',
        fosId: 'fos-1',
        fosName: 'FOS',
        agentId: 'emp-1',
        agentName: 'Agent One',
        principalAmount: 10000,
        overdueAmount: 5000,
        ptpAmount: 0,
        dpd: 30,
        disposition: 'CBK',
        dpCode: 'CBK-1',
        vintage: '1-3M',
        lastContactedAt: new Date().toISOString(),
        nextFollowUpAt: new Date().toISOString(),
        status: 'Active',
      });

      const unallocated = runPreCallChecks({
        phone: '9096878708',
        agentId: 'emp-1',
        agentName: 'Agent One',
        userRole: 'Employee',
        dryRun: true,
      });
      expect(unallocated.allowed).toBe(false);
      expect(unallocated.code).toBe('ALLOCATION_REQUIRED');

      const allocated = runPreCallChecks({
        phone: '9820117766',
        agentId: 'emp-1',
        agentName: 'Agent One',
        userRole: 'Employee',
        dryRun: true,
      });
      expect(allocated.allowed).toBe(true);

      telephonyStore.compliance.roleDialPolicy.Employee = { canDial: true, freeDial: true };
      const freeDialEnabled = runPreCallChecks({
        phone: '9096878708',
        agentId: 'emp-1',
        agentName: 'Agent One',
        userRole: 'Employee',
        dryRun: true,
      });
      expect(freeDialEnabled.allowed).toBe(true);

      const dncWarn = runPreCallChecks({
        phone: '+919820119988',
        userRole: 'Super Admin',
        dryRun: true,
      });
      expect(dncWarn.allowed).toBe(false);
      expect(dncWarn.code).toBe('DNC_WARNING');
      expect(dncWarn.canOverride).toBe(true);

      const dncOverridden = runPreCallChecks({
        phone: '+919820119988',
        userRole: 'Super Admin',
        dncOverrideReason: 'Inbound customer callback requested',
        dryRun: true,
      });
      expect(dncOverridden.allowed).toBe(true);
      expect(dncOverridden.dncOverridden).toBe(true);
    } finally {
      telephonyStore.compliance.roleDialPolicy.Employee = prevEmpPolicy;
      mockDb.accounts.length = prevAccountsLen;
      telephonyStore.dndList.delete('+919820119988');
    }
  });

  it('handles Vobiz hangup + recording webhooks idempotently, matches by from/to window, and stores raw events', async () => {
    const express = (await import('express')).default;
    const { createVobizWebhookRouter } = await import('./webhooks');
    const fakeIo = { emit: () => true } as unknown as import('socket.io').Server;

    const app = express();
    app.use('/api/webhooks/vobiz', createVobizWebhookRouter(fakeIo));
    const srv = app.listen(0);
    const port = (srv.address() as import('net').AddressInfo).port;

    const localCallId = `webrtc-test-${Date.now()}`;
    telephonyStore.calls.unshift({
      id: `tcall-wh-${Date.now()}`,
      callUuid: localCallId,
      internalCallId: localCallId,
      source: 'webrtc',
      direction: 'outbound',
      from: '+918064272029',
      to: '+919096878708',
      maskedFrom: '+918064272029',
      maskedTo: '+91 ••••• 8708',
      status: 'in-progress',
      startedAt: new Date().toISOString(),
      answeredAt: new Date().toISOString(),
      durationSec: 0,
      billsec: 0,
      costInr: 0,
      recordingReady: false,
      recordingStatus: 'pending',
    });

    try {
      const hRes = await fetch(`http://127.0.0.1:${port}/api/webhooks/vobiz/hangup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          CallUUID: 'vbz-match-window-1',
          To: '+919096878708',
          BillDuration: 24,
          TotalCost: 0.18,
          HangupCause: 'NORMAL_CLEARING',
        }),
      });
      expect(hRes.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));

      const matched = telephonyStore.calls.find((c) => c.callUuid === localCallId);
      expect(matched?.providerCallId).toBe('vbz-match-window-1');
      expect(matched?.billableSeconds).toBe(24);
      expect(matched?.durationSec).toBe(24);
      expect(matched?.providerConfirmedDuration).toBe(true);
      expect(matched?.recordingStatus).toBe('processing');

      // Duplicate recording webhook must be idempotent
      const recPayload = {
        CallUUID: 'vbz-match-window-1',
        RecordingID: 'rec-abc-123',
        RecordFile: 'https://api.vobiz.ai/api/v1/Account/acc/Recording/rec-abc-123',
        RecordingDuration: 24,
      };
      const r1 = await fetch(`http://127.0.0.1:${port}/api/webhooks/vobiz/recording`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recPayload),
      });
      const r2 = await fetch(`http://127.0.0.1:${port}/api/webhooks/vobiz/recording`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recPayload),
      });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));
      expect(matched?.recordingProviderId).toBe('rec-abc-123');
      expect(matched?.recordingDuration).toBe(24);

      // Unmatched webhook returns 200 fast and logs error in rawWebhookEvents
      const unmatched = await fetch(`http://127.0.0.1:${port}/api/webhooks/vobiz/hangup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ CallUUID: 'vbz-unknown-999', BillDuration: 10 }),
      });
      expect(unmatched.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));
      const rawErr = telephonyStore.rawWebhookEvents.find((e) => e.error?.includes('vbz-unknown-999'));
      expect(rawErr).toBeDefined();
      expect(rawErr?.processed).toBe(false);
    } finally {
      telephonyStore.calls = telephonyStore.calls.filter((c) => c.callUuid !== localCallId);
      srv.close();
    }
  });

  it('recovers processing recordings via fallback sync and fails recordings older than 30 minutes', async () => {
    const { runRecordingFallbackSync } = await import('./provider');
    const idOk = `tcall-fb-ok-${Date.now()}`;
    const idOld = `tcall-fb-old-${Date.now()}`;

    telephonyStore.calls.unshift(
      {
        id: idOk,
        callUuid: idOk,
        providerCallId: 'vbz-fb-ok',
        direction: 'outbound',
        from: '+918064272029',
        to: '+919096878708',
        maskedFrom: '+918064272029',
        maskedTo: '+91 ••••• 8708',
        status: 'completed',
        startedAt: new Date(Date.now() - 90_000).toISOString(),
        endedAt: new Date(Date.now() - 45_000).toISOString(),
        durationSec: 24,
        billsec: 24,
        costInr: 0.18,
        recordingReady: false,
        recordingStatus: 'processing',
        recordingAttempts: 0,
      },
      {
        id: idOld,
        callUuid: idOld,
        providerCallId: 'vbz-fb-old',
        direction: 'outbound',
        from: '+918064272029',
        to: '+919096878708',
        maskedFrom: '+918064272029',
        maskedTo: '+91 ••••• 8708',
        status: 'completed',
        startedAt: new Date(Date.now() - 40 * 60_000).toISOString(),
        endedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
        durationSec: 15,
        billsec: 15,
        costInr: 0.12,
        recordingReady: false,
        recordingStatus: 'processing',
        recordingAttempts: 0,
      },
    );

    const mockProvider = {
      mode: 'vobiz',
      syncCdrs: async () => ({ synced: 1, updated: 0 }),
      fetchRecordingAudio: async (call: import('./types').TelephonyCallRecord) => {
        if (call.id === idOk) {
          call.recordingStatus = 'available';
          call.recordingReady = true;
          call.recordingUrl = `/api/call-logs/${call.id}/recording`;
          return { buffer: Buffer.from('ID3mock'), contentType: 'audio/mpeg', ext: 'mp3' };
        }
        return null;
      },
    } as unknown as import('./provider').TelephonyProvider;

    try {
      const res = await runRecordingFallbackSync(mockProvider);
      expect(res.checked).toBeGreaterThanOrEqual(2);
      expect(res.recovered).toBeGreaterThanOrEqual(1);
      expect(res.markedFailed).toBeGreaterThanOrEqual(1);

      const okCall = telephonyStore.calls.find((c) => c.id === idOk);
      const oldCall = telephonyStore.calls.find((c) => c.id === idOld);
      expect(okCall?.recordingStatus).toBe('available');
      expect(okCall?.recordingUrl).toBe(`/api/call-logs/${idOk}/recording`);
      expect(oldCall?.recordingStatus).toBe('failed');
      expect(oldCall?.lastError).toContain('30 minutes');
    } finally {
      telephonyStore.calls = telephonyStore.calls.filter((c) => c.id !== idOk && c.id !== idOld);
    }
  });
});
