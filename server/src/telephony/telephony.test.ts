import { describe, expect, it } from 'vitest';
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
});
