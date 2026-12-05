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
});
