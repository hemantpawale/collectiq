import { mockDb } from '../data/mockDb.ts';
import { encryptSecret } from './crypto.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import {
  SipEndpoint,
  TelephonyAuditEntry,
  TelephonyCallRecord,
  TelephonyCampaign,
  TelephonyComplianceConfig,
  VobizNumber,
  WebhookLogEntry,
} from './types.ts';

const envTestPhone = normalizeToE164(process.env.TEST_PHONE_1 || '+919096878708') || '+919096878708';
const envVobizCaller = process.env.VOBIZ_CALLER_ID ? normalizeToE164(process.env.VOBIZ_CALLER_ID) || '' : '';

const seededNumbers: VobizNumber[] = [
  {
    id: 'num-1',
    number: envTestPhone,
    label: 'Primary Mobile / Caller ID',
    campaignDefault: 'Q4-Prime-Recovery',
    groupDefault: 'North-A',
    applicationId: 'app-solvance-main',
    active: true,
  },
  ...(envVobizCaller && envVobizCaller !== envTestPhone
    ? [
        {
          id: 'num-2',
          number: envVobizCaller,
          label: 'Vobiz Purchased DID (Karnataka)',
          campaignDefault: 'Auto-Loan-90+',
          groupDefault: 'West-B',
          applicationId: 'app-solvance-main',
          active: true,
        },
      ]
    : []),
];

const seededEndpoints: SipEndpoint[] = [
  {
    id: 'ep-1',
    endpointId: 'vobiz-ep-01',
    username: 'agent_aarav',
    password: encryptSecret('mock-sip-pass-aarav'),
    sipUri: 'sip:agent_aarav@registrar.vobiz.ai',
    agentId: 'usr-1',
    agentName: 'Aarav Mehta',
    registered: true,
    lastRegisteredAt: new Date().toISOString(),
  },
  {
    id: 'ep-2',
    endpointId: 'vobiz-ep-02',
    username: 'agent_priya',
    password: encryptSecret('mock-sip-pass-priya'),
    sipUri: 'sip:agent_priya@registrar.vobiz.ai',
    agentId: 'usr-2',
    agentName: 'Priya Sharma',
    registered: true,
    lastRegisteredAt: new Date().toISOString(),
  },
  {
    id: 'ep-3',
    endpointId: 'vobiz-ep-03',
    username: 'agent_rohan',
    password: encryptSecret('mock-sip-pass-rohan'),
    sipUri: 'sip:agent_rohan@registrar.vobiz.ai',
    agentId: 'usr-3',
    agentName: 'Rohan Verma',
    registered: true,
    lastRegisteredAt: new Date().toISOString(),
  },
  ...mockDb.agents.slice(0, 5).map((ag, idx) => ({
    id: `ep-${idx + 4}`,
    endpointId: `vobiz-ep-0${idx + 4}`,
    username: ag.name.toLowerCase().replace(/\s+/g, '_'),
    password: encryptSecret(`mock-sip-pass-${idx + 4}`),
    sipUri: `sip:${ag.name.toLowerCase().replace(/\s+/g, '_')}@registrar.vobiz.ai`,
    agentId: ag.id,
    agentName: ag.name,
    registered: idx < 4,
    lastRegisteredAt: new Date().toISOString(),
  })),
];

const seededCalls: TelephonyCallRecord[] = mockDb.accounts.slice(0, 26).map((acc, i) => {
  const isMissed = i % 7 === 0;
  const isInbound = i % 4 === 0;
  const durationSec = isMissed ? 0 : 65 + (i * 19) % 240;
  const startedAt = new Date(Date.now() - (i + 1) * 1000 * 60 * 18).toISOString();
  const answeredAt = isMissed ? undefined : new Date(Date.parse(startedAt) + 6000).toISOString();
  const endedAt = new Date(Date.parse(startedAt) + (durationSec + 6) * 1000).toISOString();
  const callerId = seededNumbers[i % seededNumbers.length].number;

  return {
    id: `tcall-${i + 1}`,
    callUuid: `vbz-uuid-${10000 + i + 1}`,
    direction: isInbound ? 'inbound' : 'outbound',
    from: isInbound ? acc.phone : callerId,
    to: isInbound ? callerId : acc.phone,
    maskedFrom: isInbound ? maskPhoneNumber(acc.phone) : callerId,
    maskedTo: isInbound ? callerId : maskPhoneNumber(acc.phone),
    accountId: acc.id,
    accountNumber: acc.accountNumber,
    customerName: acc.customerName,
    overdueAmount: acc.overdueAmount,
    agentId: acc.agentId,
    agentName: acc.agentName,
    campaign: acc.campaign,
    status: isMissed ? 'missed' : 'completed',
    disposition: isMissed ? 'NO_ANSWER' : acc.disposition,
    wrapUpNotes: isMissed ? 'Auto-logged missed inbound call' : `Discussed ${acc.bucket} dues.`,
    startedAt,
    answeredAt,
    endedAt,
    durationSec,
    billsec: durationSec,
    costInr: Number(((durationSec / 60) * 0.45).toFixed(2)),
    recordingReady: !isMissed,
    recordingUrl: !isMissed ? `/api/telephony/recordings/vbz-uuid-${10000 + i + 1}/stream` : undefined,
    hangupCause: isMissed ? 'NO_ANSWER' : 'NORMAL_CLEARING',
    mosScore: isMissed ? undefined : 4.3,
  };
});

const seededDndList = new Set<string>([
  '+919999990001',
  '+919999990002',
  '+919876540001',
  '+919876540002',
]);

const complianceConfig: TelephonyComplianceConfig = {
  callingHoursStart: '08:00',
  callingHoursEnd: '20:00',
  timezone: 'Asia/Kolkata',
  maxDailyAttemptsPerAccount: 4,
  recordingEnabled: true,
  consentPrompt: 'This call may be recorded for quality and compliance purposes.',
  afterHoursMessage:
    'Thank you for calling Solvance Support. Our collections desk is open 8 AM to 8 PM IST. Please leave a message after the tone.',
  holidays: ['2026-01-26', '2026-08-15', '2026-10-02'],
  enableCampaigns: process.env.ENABLE_CAMPAIGNS !== 'false',
  enforceDnd: true,
  outboundKillSwitch: false,
  minWalletBalanceInr: 20,
  lowWalletWarningInr: 100,
  maxCps: 2,
  maxConcurrency: 5,
  dailyOrgCallCap: 500,
  perAgentDailyMinuteCap: 240,
  dialAllowListOnly: false,
  dialAllowList: [
    normalizeToE164(process.env.TEST_PHONE_1 || '') || '+910000009901',
    normalizeToE164(process.env.TEST_PHONE_2 || '') || '+910000009902',
  ],
};

const seededCampaigns: TelephonyCampaign[] = [
  {
    id: 'camp-1',
    name: 'B1 Early Reminder Blast',
    callerId: '+918045681001',
    status: 'Running',
    pacingCallsPerMin: 12,
    totalLeads: 140,
    dialed: 86,
    connected: 54,
    dndSkipped: 7,
    createdAt: new Date(Date.now() - 86400000).toISOString(),
  },
  {
    id: 'camp-2',
    name: 'PTP Due Today Follow-up',
    callerId: '+918045681002',
    status: 'Paused',
    pacingCallsPerMin: 8,
    totalLeads: 65,
    dialed: 28,
    connected: 19,
    dndSkipped: 2,
    createdAt: new Date(Date.now() - 3600000 * 5).toISOString(),
  },
];

export const telephonyStore = {
  numbers: seededNumbers,
  endpoints: seededEndpoints,
  calls: seededCalls,
  dndList: seededDndList,
  compliance: complianceConfig,
  campaigns: seededCampaigns,
  walletBalanceInr: 525,
  applicationId: 'app-collectiq-main',
  recentCallTimestamps: [] as number[],
  auditLogs: [] as TelephonyAuditEntry[],
  webhookLogs: [] as WebhookLogEntry[],
  processedEvents: new Set<string>(),
  usedNonces: new Set<string>(),
  apiErrorsCount: 0,
  apiRequestsCount: 0,
  recordAudit(actor: string, action: string, target: string) {
    this.auditLogs.unshift({
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor,
      action,
      target,
      timestamp: new Date().toISOString(),
    });
    if (this.auditLogs.length > 200) this.auditLogs.pop();
  },
};
