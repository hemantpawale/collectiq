import { AgentStatus, DispositionCode } from '../types.ts';

export type TelephonyProviderMode = 'vobiz' | 'unconfigured';

export type CallDirection = 'outbound' | 'inbound';

export type CallLifecycleStatus =
  | 'idle'
  | 'registering'
  | 'ready'
  | 'initiating'
  | 'dialing'
  | 'ringing'
  | 'answered'
  | 'in-progress'
  | 'connected'
  | 'on-hold'
  | 'on_hold'
  | 'ended'
  | 'completed'
  | 'missed'
  | 'busy'
  | 'failed'
  | 'no-answer'
  | 'no_answer'
  | 'rejected';

export type RecordingStatus =
  | 'pending'
  | 'processing'
  | 'available'
  | 'failed'
  | 'not_recorded'
  | 'none'
  | 'ready'
  | 'invalid';

export interface TelephonyCallRecord {
  id: string;
  callUuid: string;
  internalCallId?: string;
  providerCallId?: string;
  vobizCallUuid?: string;
  sipCallId?: string;
  source?: 'webrtc' | 'softphone' | 'api' | 'inbound' | 'device_sim';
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
  talkSeconds?: number;
  billsec: number;
  billableSeconds?: number;
  providerConfirmedDuration?: boolean;
  costInr: number;
  callCost?: number;
  recordingUrl?: string;
  remoteRecordingUrl?: string;
  recordingPath?: string;
  recordingId?: string;
  recordingProviderId?: string;
  recordingDuration?: number;
  recordingFormat?: string;
  recordingFetchedAt?: string;
  recordingAttempts?: number;
  lastError?: string;
  recordingChannels?: number;
  recordingSizeBytes?: number;
  recordingStatus?: RecordingStatus;
  recordingValidationError?: string;
  recordingReady: boolean;
  callerIdE164?: string;
  parentCallUuid?: string;
  hangupCause?: string;
  hangupCauseCode?: string;
  hangupSource?: string;
  conferenceRoom?: string;
  supervisorMode?: 'none' | 'listen' | 'whisper' | 'barge';
  mosScore?: number;
  idempotencyKey?: string;
  providerRoute?: 'vobiz' | 'jiobusiness_sip';
  lenderId?: string;
  callPurpose?: 'collections' | 'reminder' | 'regulated_1600' | 'service' | 'test';
  legType?: 'outbound_ai' | 'human_transfer' | 'inbound_forwarded' | 'outbound_agent';
  providerReportedCallerId?: string;
  callerIdVerified?: boolean;
  telecomCostInr?: number | null;
  aiVoiceCostInr?: number | null;
  transferCostInr?: number | null;
  costSource?: 'provider_actual' | 'estimate' | 'unavailable';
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
  e164?: string;
  number: string;
  label: string;
  region?: string;
  status?: 'active' | 'inactive';
  campaignDefault?: string;
  groupDefault?: string;
  applicationId: string;
  attachedToApp?: boolean;
  isActiveInApp?: boolean;
  isDefault?: boolean;
  lastSyncedAt?: string;
  active: boolean;
}

export type DialMode = 'live' | 'test';

export interface RoleDialPolicy {
  canDial: boolean;
  freeDial: boolean;
}

export interface TelephonyComplianceConfig {
  callingHoursStart: string; // HH:mm
  callingHoursEnd: string;   // HH:mm
  enforceCallingHours: boolean;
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
  perAgentDailyCallCap: number;
  perAgentDailyMinuteCap: number;
  rateLimitPerMinute: number;
  dialMode: DialMode;
  testAllowList: string[];
  roleDialPolicy: Record<string, RoleDialPolicy>;
  allowDeviceSimCalling?: boolean;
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

export interface RawWebhookEvent {
  id: string;
  provider: 'vobiz';
  eventType: string;
  payload: Record<string, unknown>;
  receivedAt: string;
  processed: boolean;
  error?: string;
}

export interface TelephonyAgentPresence {
  agentId: string;
  agentName: string;
  status: AgentStatus | 'On Call' | 'Wrap-up';
  activeCallUuid?: string;
}
