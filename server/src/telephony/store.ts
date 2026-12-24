import { encryptSecret } from './crypto.ts';
import { normalizeToE164 } from './phone.ts';
import {
  RawWebhookEvent,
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

const envSipUser = (process.env.VOBIZ_SIP_USERNAME || '').trim();
const envSipPass = (process.env.VOBIZ_SIP_PASSWORD || '').trim();
const envSipEndpointId = (process.env.VOBIZ_SIP_ENDPOINT_ID || '').trim();

const seededEndpoints: SipEndpoint[] =
  envSipUser && envSipPass
    ? [
        {
          id: 'ep-env-1',
          endpointId: envSipEndpointId || envSipUser,
          username: envSipUser,
          password: encryptSecret(envSipPass),
          sipUri: `sip:${envSipUser}@registrar.vobiz.ai`,
          agentId: 'usr-0',
          agentName: 'Super Admin',
          registered: false,
          lastRegisteredAt: new Date().toISOString(),
        },
      ]
    : [];

const seededDndList = new Set<string>([]);

export const DEFAULT_ROLE_DIAL_POLICY = {
  'Super Admin': { canDial: true, freeDial: true },
  Admin: { canDial: true, freeDial: true },
  Manager: { canDial: true, freeDial: true },
  'Agency Admin': { canDial: true, freeDial: true },
  Supervisor: { canDial: true, freeDial: true },
  Employee: { canDial: true, freeDial: false },
  Agent: { canDial: true, freeDial: false },
  FOS: { canDial: true, freeDial: false },
};

const envDialMode = (process.env.DIAL_MODE || '').trim().toLowerCase() === 'test' ? 'test' : 'live';

const complianceConfig: TelephonyComplianceConfig = {
  callingHoursStart: '08:00',
  callingHoursEnd: '20:00',
  enforceCallingHours: false,
  timezone: 'Asia/Kolkata',
  maxDailyAttemptsPerAccount: 6,
  recordingEnabled: true,
  consentPrompt: 'This call may be recorded for quality and compliance purposes.',
  afterHoursMessage:
    'Thank you for calling Solvance Support. Our collections desk is open 8 AM to 8 PM IST. Please leave a message after the tone.',
  holidays: ['2026-01-26', '2026-08-15', '2026-10-02'],
  enableCampaigns: process.env.ENABLE_CAMPAIGNS !== 'false',
  enforceDnd: true,
  outboundKillSwitch: false,
  minWalletBalanceInr: Number(process.env.VOBIZ_MIN_BALANCE_INR || 20),
  lowWalletWarningInr: 100,
  maxCps: 2,
  maxConcurrency: 5,
  dailyOrgCallCap: 1000,
  perAgentDailyCallCap: 500,
  perAgentDailyMinuteCap: 240,
  rateLimitPerMinute: 30,
  dialMode: envDialMode,
  testAllowList: [],
  roleDialPolicy: { ...DEFAULT_ROLE_DIAL_POLICY },
  allowDeviceSimCalling: true,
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
  rawWebhookEvents: [] as RawWebhookEvent[],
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
