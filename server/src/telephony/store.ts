import { encryptSecret } from './crypto.ts';
import { normalizeToE164 } from './phone.ts';
import {
  SipEndpoint,
  TelephonyAuditEntry,
  TelephonyCallRecord,
  TelephonyCampaign,
  TelephonyComplianceConfig,
  VobizNumber,
  WebhookLogEntry,
} from './types.ts';

const envVobizCaller = normalizeToE164(process.env.VOBIZ_CALLER_ID || '+918064272029') || '+918064272029';

const seededNumbers: VobizNumber[] = [
  {
    id: 'num-1',
    number: envVobizCaller,
    label: envVobizCaller,
    campaignDefault: 'Default',
    groupDefault: 'HQ',
    applicationId: 'app-solvance-main',
    active: true,
  },
];

const seededEndpoints: SipEndpoint[] = [
  {
    id: 'ep-1',
    endpointId: 'vobiz-ep-01',
    username: 'agent_superadmin',
    password: encryptSecret('mock-sip-pass-superadmin'),
    sipUri: 'sip:agent_superadmin@registrar.vobiz.ai',
    agentId: 'usr-0',
    agentName: 'Super Admin',
    registered: true,
    lastRegisteredAt: new Date().toISOString(),
  },
];

const seededDndList = new Set<string>([]);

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

export const telephonyStore = {
  numbers: seededNumbers,
  endpoints: seededEndpoints,
  calls: [] as TelephonyCallRecord[],
  dndList: seededDndList,
  compliance: complianceConfig,
  campaigns: [] as TelephonyCampaign[],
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
