import crypto from 'crypto';
import { mockDb } from '../data/mockDb.ts';
import {
  AgencyVoiceConfig,
  VoiceCallLegType,
  VoiceCallPurpose,
  VoiceControlledTestCall,
  VoiceCostLedgerEntry,
  VoiceCostSource,
  VoiceProviderRoute,
} from '../types.ts';
import { normalizeToE164 } from './phone.ts';
import { telephonyStore } from './store.ts';

export interface RouteReadinessResult {
  route: VoiceProviderRoute;
  label: string;
  configured: boolean;
  status: 'active' | 'pending_provider_setup' | 'ready_for_test';
  missingRequirements: string[];
}

export interface ResolveVoiceRouteInput {
  agencyId?: string | null;
  lenderId?: string | null;
  callPurpose?: VoiceCallPurpose;
  requestedRoute?: VoiceProviderRoute;
  requestedCallerId?: string | null;
  isInbound?: boolean;
  isSuperAdmin?: boolean;
  allowReadyForTest?: boolean;
}

export interface ResolveVoiceRouteResult {
  allowed: boolean;
  code?:
    | 'ROUTE_NOT_CONFIGURED'
    | 'ROUTE_POLICY_VIOLATION'
    | 'UNAPPROVED_CALLER_ID'
    | 'CALLBACK_CANNOT_OVERRIDE_CALLER_ID'
    | 'SERIES_1600_REQUIRED'
    | 'IDENTITY_NOT_ACTIVE'
    | 'SIMULATED_PROVIDER_BLOCKED';
  reason?: string;
  providerRoute: VoiceProviderRoute;
  outboundCallerId: string | null;
  callerIdVerified: boolean;
  lenderId: string | null;
  callPurpose: VoiceCallPurpose;
  transferAllowed: boolean;
  transferDestination: string | null;
}

export function getOrDefaultAgencyVoiceConfig(agencyId: string): AgencyVoiceConfig {
  const existing = mockDb.agencyVoiceConfigs.find((c) => c.agencyId === agencyId);
  if (existing) return existing;

  const activeAgencyDid = mockDb.assignedNumbers.find(
    (n) => n.agencyId === agencyId && n.status === 'active',
  );
  const defaultCallerId = activeAgencyDid?.phoneNumber
    ? normalizeToE164(activeAgencyDid.phoneNumber)
    : null;

  return {
    id: `avc-${agencyId}`,
    agencyId,
    callbackNumber: null,
    callbackVerificationStatus: 'unverified',
    callbackVerificationMethod: null,
    callbackVerificationEvidence: null,
    callbackVerifiedAt: null,
    callbackVerifiedBy: null,
    transferDestination: null,
    transferEnabled: false,
    transferRequirePolicy: true,
    providerRoute: 'vobiz',
    outboundCallerId: defaultCallerId,
    outboundIdentityState: defaultCallerId ? 'active' : 'pending_provider_setup',
    carrierApprovalDocRef: defaultCallerId ? 'vobiz-provisioned-did' : null,
    outboundIdentityProviderReported: defaultCallerId,
    outboundIdentityVerifiedAt: null,
    outboundIdentityVerifiedBy: null,
    inboundForwarding: {
      enabled: false,
      mode: 'disabled',
      inboundAiDid: null,
      forwardingVerified: false,
      notes: '',
    },
    jioSip: {
      sipDomain: null,
      sipTrunkId: null,
      outboundProxy: null,
      mediaGatewayUrl: null,
      authUsername: null,
      transport: 'TLS',
    },
    lenderPolicies: [],
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  };
}

export function getJioBusinessSipReadiness(config?: AgencyVoiceConfig | null): RouteReadinessResult {
  const missing: string[] = [];
  const sipHost = (process.env.JIO_SIP_TRUNK_HOST || config?.jioSip?.sipDomain || '').trim();
  const trunkId = (process.env.JIO_SIP_TRUNK_ID || config?.jioSip?.sipTrunkId || '').trim();
  const authUser = (process.env.JIO_SIP_AUTH_USERNAME || config?.jioSip?.authUsername || '').trim();
  const authPass = (process.env.JIO_SIP_AUTH_PASSWORD || '').trim();
  const mediaGw = (process.env.JIO_MEDIA_GATEWAY_URL || config?.jioSip?.mediaGatewayUrl || '').trim();

  if (!sipHost) missing.push('JioBusiness SIP trunk domain/host (JIO_SIP_TRUNK_HOST)');
  if (!trunkId) missing.push('Provisioned JioBusiness SIP Trunk ID');
  if (!authUser || !authPass) missing.push('SIP authentication credentials (JIO_SIP_AUTH_USERNAME / JIO_SIP_AUTH_PASSWORD)');
  if (!mediaGw) missing.push('Bidirectional AI media gateway / SBC endpoint reachable from Render (JIO_MEDIA_GATEWAY_URL)');
  if (config && !config.carrierApprovalDocRef) {
    missing.push('Carrier approval document / CLI authorization reference for outbound identity');
  }

  const configured = missing.length === 0;
  return {
    route: 'jiobusiness_sip',
    label: 'JioBusiness SIP Trunk',
    configured,
    status: configured ? 'ready_for_test' : 'pending_provider_setup',
    missingRequirements: missing,
  };
}

export function getVobizRouteReadiness(): RouteReadinessResult {
  const missing: string[] = [];
  if (!(process.env.VOBIZ_AUTH_ID || '').trim()) missing.push('VOBIZ_AUTH_ID');
  if (!(process.env.VOBIZ_AUTH_TOKEN || '').trim()) missing.push('VOBIZ_AUTH_TOKEN');
  const configured = missing.length === 0;
  return {
    route: 'vobiz',
    label: 'VoBiz Voice & WebRTC',
    configured,
    status: configured ? 'active' : 'pending_provider_setup',
    missingRequirements: missing,
  };
}

export function getProvisionedIdentitiesForAgency(
  agencyId: string,
  route: VoiceProviderRoute,
): Array<{ number: string; source: string; status: string }> {
  if (route === 'vobiz') {
    const agencyDids = mockDb.assignedNumbers
      .filter((n) => n.agencyId === agencyId && n.status === 'active')
      .map((n) => ({
        number: normalizeToE164(n.phoneNumber) || n.phoneNumber,
        source: 'vobiz_assigned_did',
        status: n.status,
      }));
    const storeNumbers = telephonyStore.numbers
      .filter((n) => n.status === 'active')
      .map((n) => ({
        number: normalizeToE164(n.number) || n.number,
        source: 'vobiz_pool',
        status: n.status || 'active',
      }));
    const seen = new Set<string>();
    const combined: Array<{ number: string; source: string; status: string }> = [];
    for (const item of [...agencyDids, ...storeNumbers]) {
      if (!seen.has(item.number)) {
        seen.add(item.number);
        combined.push(item);
      }
    }
    return combined;
  }

  // JioBusiness SIP: only carrier-approved outbound caller ID on the config
  const cfg = mockDb.agencyVoiceConfigs.find((c) => c.agencyId === agencyId);
  if (cfg?.outboundCallerId && cfg.carrierApprovalDocRef) {
    return [
      {
        number: cfg.outboundCallerId,
        source: 'jiobusiness_carrier_approved',
        status: cfg.outboundIdentityState,
      },
    ];
  }
  return [];
}

export function resolveVoiceRouteAndIdentity(input: ResolveVoiceRouteInput): ResolveVoiceRouteResult {
  const purpose: VoiceCallPurpose = input.callPurpose || 'collections';
  const agencyId = input.agencyId || null;

  if (process.env.NODE_ENV === 'production' && process.env.VOICE_SIMULATED_PROVIDER === 'true') {
    return {
      allowed: false,
      code: 'SIMULATED_PROVIDER_BLOCKED',
      reason: 'Simulated telephony providers are strictly blocked in production.',
      providerRoute: 'vobiz',
      outboundCallerId: null,
      callerIdVerified: false,
      lenderId: input.lenderId || null,
      callPurpose: purpose,
      transferAllowed: false,
      transferDestination: null,
    };
  }

  const config = agencyId ? getOrDefaultAgencyVoiceConfig(agencyId) : null;
  const effectiveRoute: VoiceProviderRoute = input.requestedRoute || config?.providerRoute || 'vobiz';
  const requestedCallerE164 = input.requestedCallerId ? normalizeToE164(input.requestedCallerId) : null;

  // Enforce callback number separation: callbackNumber can never be used as outbound caller ID
  // unless it is explicitly provisioned & carrier-approved as outboundCallerId and active.
  if (
    requestedCallerE164 &&
    config?.callbackNumber &&
    requestedCallerE164 === normalizeToE164(config.callbackNumber) &&
    (config.outboundCallerId !== requestedCallerE164 || !config.carrierApprovalDocRef)
  ) {
    return {
      allowed: false,
      code: 'CALLBACK_CANNOT_OVERRIDE_CALLER_ID',
      reason:
        'Agency callback number cannot be used as outbound AI caller ID without documented carrier approval and controlled test verification.',
      providerRoute: effectiveRoute,
      outboundCallerId: null,
      callerIdVerified: false,
      lenderId: input.lenderId || null,
      callPurpose: purpose,
      transferAllowed: false,
      transferDestination: null,
    };
  }

  // Enforce explicit JioBusiness SIP readiness (never silently fall back to VoBiz)
  if (effectiveRoute === 'jiobusiness_sip') {
    const jioReadiness = getJioBusinessSipReadiness(config);
    if (!jioReadiness.configured) {
      return {
        allowed: false,
        code: 'ROUTE_NOT_CONFIGURED',
        reason: `JioBusiness SIP route is pending_provider_setup: ${jioReadiness.missingRequirements.join('; ')}`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: input.lenderId || null,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
  }

  // Enforce lender policy if lenderId is configured
  const lenderPolicy = input.lenderId
    ? config?.lenderPolicies.find((lp) => lp.lenderId === input.lenderId)
    : undefined;

  if (lenderPolicy) {
    if (lenderPolicy.approvedRoute !== effectiveRoute) {
      return {
        allowed: false,
        code: 'ROUTE_POLICY_VIOLATION',
        reason: `Lender "${lenderPolicy.lenderName}" requires route "${lenderPolicy.approvedRoute}". Explicit route "${effectiveRoute}" is not permitted.`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: lenderPolicy.lenderId,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
    if (!lenderPolicy.approvedCallPurposes.includes(purpose) && purpose !== 'test') {
      return {
        allowed: false,
        code: 'ROUTE_POLICY_VIOLATION',
        reason: `Call purpose "${purpose}" is not approved for lender "${lenderPolicy.lenderName}".`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: lenderPolicy.lenderId,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
  }

  // Resolve authorized outbound identity
  const resolvedCallerId = requestedCallerE164 || config?.outboundCallerId || null;

  if (effectiveRoute === 'vobiz') {
    const provisioned = agencyId ? getProvisionedIdentitiesForAgency(agencyId, 'vobiz') : [];
    if (requestedCallerE164 && agencyId && !input.isSuperAdmin) {
      const isAuthorized =
        provisioned.some((p) => p.number === requestedCallerE164) ||
        (config?.outboundCallerId === requestedCallerE164 && config.outboundIdentityState === 'active');
      if (!isAuthorized) {
        return {
          allowed: false,
          code: 'UNAPPROVED_CALLER_ID',
          reason: `Caller ID ${requestedCallerE164} is not provisioned/approved for this agency on route "vobiz".`,
          providerRoute: effectiveRoute,
          outboundCallerId: null,
          callerIdVerified: false,
          lenderId: input.lenderId || null,
          callPurpose: purpose,
          transferAllowed: false,
          transferDestination: null,
        };
      }
    }
  } else if (effectiveRoute === 'jiobusiness_sip') {
    if (!config?.outboundCallerId || !config.carrierApprovalDocRef) {
      return {
        allowed: false,
        code: 'UNAPPROVED_CALLER_ID',
        reason: 'JioBusiness SIP requires a carrier-approved outbound caller ID and approval reference.',
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: input.lenderId || null,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
    if (requestedCallerE164 && requestedCallerE164 !== config.outboundCallerId) {
      return {
        allowed: false,
        code: 'UNAPPROVED_CALLER_ID',
        reason: `Caller ID ${requestedCallerE164} does not match the agency's approved JioBusiness SIP identity.`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: input.lenderId || null,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
    const isStateValid =
      config.outboundIdentityState === 'active' ||
      (input.allowReadyForTest === true && config.outboundIdentityState === 'ready_for_test');
    if (!isStateValid) {
      return {
        allowed: false,
        code: 'IDENTITY_NOT_ACTIVE',
        reason: `Outbound identity is "${config.outboundIdentityState}". Complete controlled test verification before placing calls.`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: input.lenderId || null,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
  }

  // Enforce 1600-series requirement for regulated collections if configured
  if (lenderPolicy?.require1600Series || purpose === 'regulated_1600') {
    const digits = (resolvedCallerId || '').replace(/\D/g, '');
    const is1600 = digits.startsWith('911600') || digits.startsWith('1600');
    if (!is1600) {
      return {
        allowed: false,
        code: 'SERIES_1600_REQUIRED',
        reason: 'Regulated collection policy requires a provisioned 1600-series caller ID.',
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: input.lenderId || null,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
  }

  if (lenderPolicy && lenderPolicy.approvedCallerIds.length > 0 && resolvedCallerId) {
    const normalizedApproved = lenderPolicy.approvedCallerIds.map((id) => normalizeToE164(id) || id);
    if (!normalizedApproved.includes(resolvedCallerId)) {
      return {
        allowed: false,
        code: 'UNAPPROVED_CALLER_ID',
        reason: `Caller ID ${resolvedCallerId} is not in lender "${lenderPolicy.lenderName}" approved caller ID list.`,
        providerRoute: effectiveRoute,
        outboundCallerId: null,
        callerIdVerified: false,
        lenderId: lenderPolicy.lenderId,
        callPurpose: purpose,
        transferAllowed: false,
        transferDestination: null,
      };
    }
  }

  const transferAllowed = Boolean(
    config?.transferEnabled &&
      config?.transferDestination &&
      (!lenderPolicy || lenderPolicy.transferAllowed),
  );

  return {
    allowed: true,
    providerRoute: effectiveRoute,
    outboundCallerId: resolvedCallerId,
    callerIdVerified: Boolean(config?.outboundIdentityState === 'active' && config?.outboundIdentityVerifiedAt),
    lenderId: input.lenderId || null,
    callPurpose: purpose,
    transferAllowed,
    transferDestination: transferAllowed ? config?.transferDestination || null : null,
  };
}

export function upsertVoiceCostLedgerEntry(params: {
  callAttemptId: string;
  callUuid: string;
  parentCallUuid?: string | null;
  agencyId: string;
  lenderId?: string | null;
  callPurpose?: VoiceCallPurpose;
  providerRoute?: VoiceProviderRoute;
  legType?: VoiceCallLegType;
  selectedOutboundIdentity?: string | null;
  providerCallId?: string | null;
  providerReportedCallerId?: string | null;
  callerIdVerified?: boolean;
  status: string;
  startedAt: string;
  answeredAt?: string | null;
  endedAt?: string | null;
  connectedSeconds?: number;
  billedSeconds?: number;
  telecomCostInr?: number | null;
  aiVoiceCostInr?: number | null;
  numberRentalCostInr?: number | null;
  transferCostInr?: number | null;
  costSource?: VoiceCostSource;
}): VoiceCostLedgerEntry {
  const now = new Date().toISOString();
  const existing = mockDb.voiceCostLedger.find(
    (e) => e.callAttemptId === params.callAttemptId || e.callUuid === params.callUuid,
  );

  const telecom = params.telecomCostInr ?? existing?.telecomCostInr ?? null;
  const aiVoice = params.aiVoiceCostInr ?? existing?.aiVoiceCostInr ?? null;
  const rental = params.numberRentalCostInr ?? existing?.numberRentalCostInr ?? null;
  const transfer = params.transferCostInr ?? existing?.transferCostInr ?? null;
  const hasAnyCost = [telecom, aiVoice, rental, transfer].some((v) => typeof v === 'number');
  const totalCostInr = hasAnyCost
    ? Number(((telecom || 0) + (aiVoice || 0) + (rental || 0) + (transfer || 0)).toFixed(4))
    : null;

  if (existing) {
    existing.providerCallId = params.providerCallId || existing.providerCallId;
    existing.providerReportedCallerId = params.providerReportedCallerId || existing.providerReportedCallerId;
    existing.callerIdVerified = params.callerIdVerified ?? existing.callerIdVerified;
    existing.status = params.status || existing.status;
    existing.answeredAt = params.answeredAt ?? existing.answeredAt;
    existing.endedAt = params.endedAt ?? existing.endedAt;
    existing.connectedSeconds = params.connectedSeconds ?? existing.connectedSeconds;
    existing.billedSeconds = params.billedSeconds ?? existing.billedSeconds;
    existing.telecomCostInr = telecom;
    existing.aiVoiceCostInr = aiVoice;
    existing.numberRentalCostInr = rental;
    existing.transferCostInr = transfer;
    existing.totalCostInr = totalCostInr;
    existing.costSource = params.costSource || existing.costSource;
    existing.updatedAt = now;
    return existing;
  }

  const created: VoiceCostLedgerEntry = {
    id: `vcl-${crypto.randomUUID()}`,
    callAttemptId: params.callAttemptId,
    callUuid: params.callUuid,
    parentCallUuid: params.parentCallUuid || null,
    agencyId: params.agencyId,
    lenderId: params.lenderId || null,
    callPurpose: params.callPurpose || 'collections',
    providerRoute: params.providerRoute || 'vobiz',
    legType: params.legType || 'outbound_agent',
    selectedOutboundIdentity: params.selectedOutboundIdentity || null,
    providerCallId: params.providerCallId || null,
    providerReportedCallerId: params.providerReportedCallerId || null,
    callerIdVerified: Boolean(params.callerIdVerified),
    status: params.status,
    startedAt: params.startedAt,
    answeredAt: params.answeredAt || null,
    endedAt: params.endedAt || null,
    connectedSeconds: params.connectedSeconds || 0,
    billedSeconds: params.billedSeconds || 0,
    telecomCostInr: telecom,
    aiVoiceCostInr: aiVoice,
    numberRentalCostInr: rental,
    transferCostInr: transfer,
    totalCostInr,
    costSource: params.costSource || (hasAnyCost ? 'provider_actual' : 'unavailable'),
    createdAt: now,
    updatedAt: now,
  };
  mockDb.voiceCostLedger.unshift(created);
  return created;
}

export function computeAgencyRouteCostComparison(agencyId: string) {
  const routes: VoiceProviderRoute[] = ['vobiz', 'jiobusiness_sip'];
  const ledgerRows = mockDb.voiceCostLedger.filter((e) => e.agencyId === agencyId);
  const ledgerCallUuids = new Set(ledgerRows.map((e) => e.callUuid));

  // Include historical telephonyStore.calls for this agency that predate voiceCostLedger
  const legacyCalls = telephonyStore.calls.filter(
    (c) => (c.agencyId || 'ag-1') === agencyId && !ledgerCallUuids.has(c.callUuid),
  );

  return routes.map((route) => {
    const rows = ledgerRows.filter((r) => r.providerRoute === route);
    const legacy = route === 'vobiz' ? legacyCalls.filter((c) => (c.providerRoute || 'vobiz') === 'vobiz') : [];

    const totalCalls = rows.length + legacy.length;
    const connectedRows = rows.filter((r) => r.connectedSeconds > 0);
    const connectedLegacy = legacy.filter((c) => (c.talkSeconds || c.durationSec || 0) > 0);
    const connectedCalls = connectedRows.length + connectedLegacy.length;

    const connectedSeconds =
      rows.reduce((sum, r) => sum + (r.connectedSeconds || 0), 0) +
      legacy.reduce((sum, c) => sum + (c.talkSeconds || c.durationSec || 0), 0);
    const billedSeconds =
      rows.reduce((sum, r) => sum + (r.billedSeconds || 0), 0) +
      legacy.reduce((sum, c) => sum + (c.billableSeconds || c.billsec || 0), 0);

    let telecomSum = 0;
    let hasTelecom = false;
    let aiSum = 0;
    let hasAi = false;
    let rentalSum = 0;
    let hasRental = false;
    let transferSum = 0;
    let hasTransfer = false;
    let missingCostCount = 0;
    const sources = new Set<string>();

    for (const r of rows) {
      sources.add(r.costSource);
      if (typeof r.telecomCostInr === 'number') {
        telecomSum += r.telecomCostInr;
        hasTelecom = true;
      }
      if (typeof r.aiVoiceCostInr === 'number') {
        aiSum += r.aiVoiceCostInr;
        hasAi = true;
      }
      if (typeof r.numberRentalCostInr === 'number') {
        rentalSum += r.numberRentalCostInr;
        hasRental = true;
      }
      if (typeof r.transferCostInr === 'number') {
        transferSum += r.transferCostInr;
        hasTransfer = true;
      }
      if (r.costSource === 'unavailable' || r.totalCostInr === null) {
        missingCostCount += 1;
      }
    }

    for (const c of legacy) {
      if (typeof c.costInr === 'number' && c.costInr > 0) {
        telecomSum += c.costInr;
        hasTelecom = true;
        sources.add(c.costSource || 'provider_actual');
      } else {
        missingCostCount += 1;
        sources.add('unavailable');
      }
    }

    const totalCostInr =
      hasTelecom || hasAi || hasRental || hasTransfer
        ? Number((telecomSum + aiSum + rentalSum + transferSum).toFixed(4))
        : null;

    const connectedMinutes = connectedSeconds / 60;
    const costPerConnectedAiMinuteInr =
      totalCostInr !== null && connectedMinutes > 0
        ? Number((totalCostInr / connectedMinutes).toFixed(4))
        : null;

    let costSource: 'provider_actual' | 'estimate' | 'unavailable' | 'mixed' = 'unavailable';
    if (sources.size === 1) {
      const only = Array.from(sources)[0];
      if (only === 'provider_actual' || only === 'estimate' || only === 'unavailable') {
        costSource = only;
      }
    } else if (sources.size > 1) {
      costSource = 'mixed';
    }

    return {
      providerRoute: route,
      totalCalls,
      connectedCalls,
      connectedSeconds,
      billedSeconds,
      telecomCostInr: hasTelecom ? Number(telecomSum.toFixed(4)) : null,
      aiVoiceCostInr: hasAi ? Number(aiSum.toFixed(4)) : null,
      numberRentalCostInr: hasRental ? Number(rentalSum.toFixed(4)) : null,
      transferCostInr: hasTransfer ? Number(transferSum.toFixed(4)) : null,
      totalCostInr,
      costPerConnectedAiMinuteInr,
      costSource,
      missingCostCount,
    };
  });
}

export function hashOtpCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim()).digest('hex');
}

export function recordControlledTestCall(entry: VoiceControlledTestCall): void {
  mockDb.voiceControlledTests.unshift(entry);
  if (mockDb.voiceControlledTests.length > 200) {
    mockDb.voiceControlledTests = mockDb.voiceControlledTests.slice(0, 200);
  }
}
