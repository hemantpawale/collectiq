import { AgentStatus, DispositionCode } from '../types.ts';

export type TelephonyProviderMode = 'mock' | 'vobiz';

export type CallDirection = 'outbound' | 'inbound';

export type CallLifecycleStatus =
  | 'initiating'
  | 'ringing'
  | 'in-progress'
  | 'on-hold'
  | 'completed'
  | 'missed'
  | 'busy'
  | 'failed'
  | 'no-answer';

export interface TelephonyCallRecord {
  id: string;
  callUuid: string;
  vobizCallUuid?: string;
  agencyId?: string | null;
  userId?: string;
  assignedNumberId?: string;
  callerId?: string;
  recipientNumber?: string;
  direction: CallDirection;
  from: string;
  to: string;
  maskedTo: string;
  maskedFrom: string;
  accountId?: string;
  accountNumber?: string;
  customerName?: string;
  overdueAmount?: number;
  agentId?: string;
  agentName?: string;
  campaign?: string;
  status: CallLifecycleStatus;
  disposition?: DispositionCode | 'NO_ANSWER' | 'BUSY' | 'WRONG_NUMBER' | 'REFUSED' | 'NOT_REACHABLE';
  wrapUpNotes?: string;
  nextActionDate?: string;
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec: number;
  durationSeconds?: number;
  billsec: number;
  costInr: number;
  callCost?: number;
  recordingUrl?: string;
  remoteRecordingUrl?: string;
  recordingReady: boolean;
  hangupCause?: string;
  conferenceRoom?: string;
  supervisorMode?: 'none' | 'listen' | 'whisper' | 'barge';
  mosScore?: number;
}

export interface SipEndpoint {
  id: string;
  endpointId: string;
  username: string;
  password: string;
  sipUri: string;
  agentId: string;
  agentName: string;
  registered: boolean;
  lastRegisteredAt: string;
}

export interface VobizNumber {
  id: string;
  number: string;
  label: string;
  campaignDefault?: string;
  groupDefault?: string;
  applicationId: string;
  active: boolean;
}

export interface TelephonyComplianceConfig {
  callingHoursStart: string; // HH:mm
  callingHoursEnd: string;   // HH:mm
  timezone: string;
  maxDailyAttemptsPerAccount: number;
  recordingEnabled: boolean;
  consentPrompt: string;
  afterHoursMessage: string;
  holidays: string[]; // YYYY-MM-DD
  enableCampaigns: boolean;
  enforceDnd: boolean;
  outboundKillSwitch: boolean;
  minWalletBalanceInr: number;
  lowWalletWarningInr: number;
  maxCps: number;
  maxConcurrency: number;
  dailyOrgCallCap: number;
  perAgentDailyMinuteCap: number;
  dialAllowListOnly: boolean;
  dialAllowList: string[];
}

export interface TelephonyCampaign {
  id: string;
  name: string;
  callerId: string;
  status: 'Draft' | 'Running' | 'Paused' | 'Completed';
  pacingCallsPerMin: number;
  totalLeads: number;
  dialed: number;
  connected: number;
  dndSkipped: number;
  createdAt: string;
}

export interface TelephonyAuditEntry {
  id: string;
  actor: string;
  action: string;
  target: string;
  timestamp: string;
}

export interface WebhookLogEntry {
  id: string;
  event: string;
  callUuid: string;
  verified: boolean;
  receivedAt: string;
}

export interface TelephonyAgentPresence {
  agentId: string;
  agentName: string;
  status: AgentStatus | 'On Call' | 'Wrap-up';
  activeCallUuid?: string;
}
