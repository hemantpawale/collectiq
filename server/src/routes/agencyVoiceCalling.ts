import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireRole, sanitizeString } from '../middleware/auth.ts';
import { maskPhoneNumber, normalizeToE164 } from '../telephony/phone.ts';
import { TelephonyProvider } from '../telephony/provider.ts';
import {
  computeAgencyRouteCostComparison,
  getJioBusinessSipReadiness,
  getOrDefaultAgencyVoiceConfig,
  getProvisionedIdentitiesForAgency,
  getVobizRouteReadiness,
  hashOtpCode,
  recordControlledTestCall,
  resolveVoiceRouteAndIdentity,
  upsertVoiceCostLedgerEntry,
} from '../telephony/voiceRoutingService.ts';
import { AgencyVoiceConfig, VoiceControlledTestCall } from '../types.ts';

const DEFAULT_CONTROLLED_TEST_NUMBER = '+919096878708';

function getControlledTestTargetE164(): string | null {
  const raw = (process.env.VOICE_CONTROLLED_TEST_NUMBER || DEFAULT_CONTROLLED_TEST_NUMBER).trim();
  return raw ? normalizeToE164(raw) : null;
}

function sanitizeVoiceConfig(cfg: AgencyVoiceConfig): Omit<AgencyVoiceConfig, 'callbackOtpCodeHash' | 'callbackOtpExpiresAt'> {
  const { callbackOtpCodeHash: _h, callbackOtpExpiresAt: _e, ...safe } = cfg;
  return safe;
}

function recordVoiceAudit(params: {
  user: AuthedRequest['user'];
  action: string;
  agencyId: string;
  before: unknown;
  after: unknown;
  ip?: string;
}) {
  mockDb.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: params.user?.sub || 'system',
    userName: params.user?.name || 'Super Admin',
    role: params.user?.role || 'Super Admin',
    action: params.action,
    entity: 'agency_voice_config',
    entityId: params.agencyId,
    beforeJson: params.before as Record<string, unknown> | null,
    afterJson: params.after as Record<string, unknown> | null,
    detailsJson: {
      agencyId: params.agencyId,
      action: params.action,
    },
    ip: params.ip,
    createdAt: new Date().toISOString(),
  });
}

export function createAgencyVoiceCallingRouter(provider: TelephonyProvider): Router {
  const router = Router();

  router.get(
    '/superadmin/agencies/:id/voice-calling',
    authenticate,
    requireRole('Super Admin'),
    (req: AuthedRequest, res) => {
      const agencyId = sanitizeString(req.params.id);
      const agency = mockDb.agencies.find((a) => a.id === agencyId);
      if (!agency) {
        res.status(404).json({ error: 'Agency not found' });
        return;
      }

      const config = getOrDefaultAgencyVoiceConfig(agencyId);
      const testTargetE164 = getControlledTestTargetE164();

      res.json({
        agency: { id: agency.id, name: agency.agencyName, code: agency.registrationNumber || agency.id },
        config: sanitizeVoiceConfig(config),
        routeReadiness: {
          vobiz: getVobizRouteReadiness(),
          jiobusiness_sip: getJioBusinessSipReadiness(config),
        },
        provisionedIdentities: {
          vobiz: getProvisionedIdentitiesForAgency(agencyId, 'vobiz'),
          jiobusiness_sip: getProvisionedIdentitiesForAgency(agencyId, 'jiobusiness_sip'),
        },
        controlledTests: mockDb.voiceControlledTests.filter((t) => t.agencyId === agencyId).slice(0, 20),
        costComparison: computeAgencyRouteCostComparison(agencyId),
        testTargetConfigured: Boolean(testTargetE164),
        testTargetMasked: testTargetE164 ? maskPhoneNumber(testTargetE164) : null,
      });
    },
  );

  const updateSchema = z.object({
    callbackNumber: z.string().nullable().optional(),
    transferDestination: z.string().nullable().optional(),
    transferEnabled: z.boolean().optional(),
    transferRequirePolicy: z.boolean().optional(),
    providerRoute: z.enum(['vobiz', 'jiobusiness_sip']).optional(),
    outboundCallerId: z.string().nullable().optional(),
    carrierApprovalDocRef: z.string().max(180).nullable().optional(),
    inboundForwarding: z
      .object({
        enabled: z.boolean(),
        mode: z.enum(['disabled', 'forwarded_ai_did', 'inbound_sip']),
        inboundAiDid: z.string().nullable(),
        forwardingVerified: z.boolean(),
        notes: z.string().max(500).default(''),
      })
      .optional(),
    jioSip: z
      .object({
        sipDomain: z.string().max(160).nullable(),
        sipTrunkId: z.string().max(120).nullable(),
        outboundProxy: z.string().max(160).nullable(),
        mediaGatewayUrl: z.string().max(240).nullable(),
        authUsername: z.string().max(120).nullable(),
        transport: z.enum(['TLS', 'UDP', 'TCP']),
      })
      .optional(),
    lenderPolicies: z
      .array(
        z.object({
          lenderId: z.string().min(1).max(80),
          lenderName: z.string().min(1).max(120),
          require1600Series: z.boolean(),
          approvedRoute: z.enum(['vobiz', 'jiobusiness_sip']),
          approvedCallPurposes: z.array(z.enum(['collections', 'reminder', 'regulated_1600', 'service', 'test'])).min(1),
          approvedCallerIds: z.array(z.string()),
          transferAllowed: z.boolean(),
        }),
      )
      .optional(),
  });

  router.put(
    '/superadmin/agencies/:id/voice-calling',
    authenticate,
    requireRole('Super Admin'),
    (req: AuthedRequest, res) => {
      const agencyId = sanitizeString(req.params.id);
      const agency = mockDb.agencies.find((a) => a.id === agencyId);
      if (!agency) {
        res.status(404).json({ error: 'Agency not found' });
        return;
      }

      const parsed = updateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid voice calling configuration', details: parsed.error.flatten() });
        return;
      }

      const current = getOrDefaultAgencyVoiceConfig(agencyId);
      const before = sanitizeVoiceConfig({ ...current });
      const data = parsed.data;

      let nextCallback = current.callbackNumber;
      let nextCallbackStatus = current.callbackVerificationStatus;
      let nextCallbackMethod = current.callbackVerificationMethod;
      let nextCallbackEvidence = current.callbackVerificationEvidence;
      let nextCallbackAt = current.callbackVerifiedAt;
      let nextCallbackBy = current.callbackVerifiedBy;

      if (data.callbackNumber !== undefined) {
        if (data.callbackNumber === null || data.callbackNumber.trim() === '') {
          nextCallback = null;
          nextCallbackStatus = 'unverified';
          nextCallbackMethod = null;
          nextCallbackEvidence = null;
          nextCallbackAt = null;
          nextCallbackBy = null;
        } else {
          const e164 = normalizeToE164(data.callbackNumber);
          if (!e164) {
            res.status(400).json({ error: 'Invalid agency callback number. Provide a valid +91 mobile number.' });
            return;
          }
          if (e164 !== current.callbackNumber) {
            nextCallback = e164;
            nextCallbackStatus = 'unverified';
            nextCallbackMethod = null;
            nextCallbackEvidence = null;
            nextCallbackAt = null;
            nextCallbackBy = null;
          }
        }
      }

      let nextTransferDest = current.transferDestination;
      if (data.transferDestination !== undefined) {
        if (data.transferDestination === null || data.transferDestination.trim() === '') {
          nextTransferDest = null;
        } else {
          const e164 = normalizeToE164(data.transferDestination);
          if (!e164) {
            res.status(400).json({ error: 'Invalid human transfer destination number.' });
            return;
          }
          nextTransferDest = e164;
        }
      }

      const nextRoute = data.providerRoute ?? current.providerRoute;
      const nextApprovalRef =
        data.carrierApprovalDocRef !== undefined ? data.carrierApprovalDocRef : current.carrierApprovalDocRef;

      let nextOutboundCallerId = current.outboundCallerId;
      let nextIdentityState = current.outboundIdentityState;
      let nextOutboundVerifiedAt = current.outboundIdentityVerifiedAt;
      let nextOutboundVerifiedBy = current.outboundIdentityVerifiedBy;

      if (data.outboundCallerId !== undefined) {
        if (data.outboundCallerId === null || data.outboundCallerId.trim() === '') {
          nextOutboundCallerId = null;
          nextIdentityState = 'pending_provider_setup';
          nextOutboundVerifiedAt = null;
          nextOutboundVerifiedBy = null;
        } else {
          const e164 = normalizeToE164(data.outboundCallerId);
          if (!e164) {
            res.status(400).json({ error: 'Invalid outbound AI caller ID.' });
            return;
          }
          // Block using agency callback number as outbound caller ID without carrier approval reference
          if (nextCallback && e164 === nextCallback && !nextApprovalRef?.trim()) {
            res.status(400).json({
              error:
                'Agency callback number cannot be assigned as outbound AI caller ID without a documented carrier approval reference.',
              code: 'CARRIER_APPROVAL_REQUIRED',
            });
            return;
          }
          // If VoBiz route, verify against provisioned VoBiz identities unless carrierApprovalDocRef is provided
          if (nextRoute === 'vobiz') {
            const provisioned = getProvisionedIdentitiesForAgency(agencyId, 'vobiz');
            const isProvisioned = provisioned.some((p) => p.number === e164);
            if (!isProvisioned && !nextApprovalRef?.trim()) {
              res.status(400).json({
                error:
                  'Selected outbound caller ID is not a provisioned VoBiz DID for this agency and has no carrier approval reference.',
                code: 'UNPROVISIONED_CALLER_ID',
              });
              return;
            }
          }
          if (e164 !== current.outboundCallerId || nextRoute !== current.providerRoute) {
            nextOutboundCallerId = e164;
            nextIdentityState =
              nextRoute === 'jiobusiness_sip' && !getJioBusinessSipReadiness({ ...current, jioSip: data.jioSip ?? current.jioSip, carrierApprovalDocRef: nextApprovalRef }).configured
                ? 'pending_provider_setup'
                : 'ready_for_test';
            nextOutboundVerifiedAt = null;
            nextOutboundVerifiedBy = null;
          }
        }
      }

      const updated: AgencyVoiceConfig = {
        ...current,
        callbackNumber: nextCallback,
        callbackVerificationStatus: nextCallbackStatus,
        callbackVerificationMethod: nextCallbackMethod,
        callbackVerificationEvidence: nextCallbackEvidence,
        callbackVerifiedAt: nextCallbackAt,
        callbackVerifiedBy: nextCallbackBy,
        transferDestination: nextTransferDest,
        transferEnabled: data.transferEnabled ?? current.transferEnabled,
        transferRequirePolicy: data.transferRequirePolicy ?? current.transferRequirePolicy,
        providerRoute: nextRoute,
        outboundCallerId: nextOutboundCallerId,
        outboundIdentityState: nextIdentityState,
        carrierApprovalDocRef: nextApprovalRef,
        outboundIdentityVerifiedAt: nextOutboundVerifiedAt,
        outboundIdentityVerifiedBy: nextOutboundVerifiedBy,
        inboundForwarding: data.inboundForwarding
          ? {
              ...data.inboundForwarding,
              inboundAiDid: data.inboundForwarding.inboundAiDid
                ? normalizeToE164(data.inboundForwarding.inboundAiDid) || data.inboundForwarding.inboundAiDid
                : null,
            }
          : current.inboundForwarding,
        jioSip: data.jioSip ?? current.jioSip,
        lenderPolicies:
          data.lenderPolicies?.map((lp) => ({
            ...lp,
            approvedCallerIds: lp.approvedCallerIds.map((id) => normalizeToE164(id) || id),
          })) ?? current.lenderPolicies,
        updatedAt: new Date().toISOString(),
        updatedBy: req.user?.sub || 'usr-0',
      };

      const idx = mockDb.agencyVoiceConfigs.findIndex((c) => c.agencyId === agencyId);
      if (idx >= 0) {
        mockDb.agencyVoiceConfigs[idx] = updated;
      } else {
        mockDb.agencyVoiceConfigs.push(updated);
      }

      recordVoiceAudit({
        user: req.user,
        action: 'UPDATE_AGENCY_VOICE_CONFIG',
        agencyId,
        before,
        after: sanitizeVoiceConfig(updated),
        ip: req.ip,
      });
      saveDatabase();

      res.json({
        config: sanitizeVoiceConfig(updated),
        routeReadiness: {
          vobiz: getVobizRouteReadiness(),
          jiobusiness_sip: getJioBusinessSipReadiness(updated),
        },
      });
    },
  );

  const verifyCallbackSchema = z.object({
    mode: z.enum(['otp_send', 'otp_confirm', 'manual']),
    otpCode: z.string().optional(),
    evidence: z.string().max(400).optional(),
  });

  router.post(
    '/superadmin/agencies/:id/voice-calling/verify-callback',
    authenticate,
    requireRole('Super Admin'),
    (req: AuthedRequest, res) => {
      const agencyId = sanitizeString(req.params.id);
      const config = getOrDefaultAgencyVoiceConfig(agencyId);
      if (!config.callbackNumber) {
        res.status(400).json({ error: 'Save an agency callback number before verifying possession.' });
        return;
      }

      const parsed = verifyCallbackSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid verification payload' });
        return;
      }

      const before = sanitizeVoiceConfig({ ...config });
      const now = new Date().toISOString();

      if (parsed.data.mode === 'otp_send') {
        const otp = String(crypto.randomInt(100000, 999999));
        config.callbackVerificationStatus = 'otp_pending';
        config.callbackVerificationMethod = 'otp';
        config.callbackOtpCodeHash = hashOtpCode(otp);
        config.callbackOtpExpiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
        config.updatedAt = now;
        config.updatedBy = req.user?.sub || 'usr-0';

        const idx = mockDb.agencyVoiceConfigs.findIndex((c) => c.agencyId === agencyId);
        if (idx >= 0) mockDb.agencyVoiceConfigs[idx] = config;
        else mockDb.agencyVoiceConfigs.push(config);

        recordVoiceAudit({
          user: req.user,
          action: 'SEND_CALLBACK_OTP',
          agencyId,
          before,
          after: sanitizeVoiceConfig(config),
          ip: req.ip,
        });
        saveDatabase();

        res.json({
          config: sanitizeVoiceConfig(config),
          message: `OTP challenge generated for ${maskPhoneNumber(config.callbackNumber)} (valid 10 min).`,
          ...(process.env.NODE_ENV === 'test' ? { devOtpPreview: otp } : {}),
        });
        return;
      }

      if (parsed.data.mode === 'otp_confirm') {
        if (!parsed.data.otpCode || !config.callbackOtpCodeHash || !config.callbackOtpExpiresAt) {
          res.status(400).json({ error: 'No active OTP challenge found. Send OTP first.' });
          return;
        }
        if (Date.now() > Date.parse(config.callbackOtpExpiresAt)) {
          res.status(400).json({ error: 'OTP has expired. Request a new OTP.' });
          return;
        }
        if (hashOtpCode(parsed.data.otpCode) !== config.callbackOtpCodeHash) {
          res.status(400).json({ error: 'Invalid OTP code.' });
          return;
        }
        config.callbackVerificationStatus = 'verified_otp';
        config.callbackVerificationMethod = 'otp';
        config.callbackVerificationEvidence = 'OTP possession check confirmed';
        config.callbackVerifiedAt = now;
        config.callbackVerifiedBy = req.user?.name || req.user?.sub || 'Super Admin';
        config.callbackOtpCodeHash = null;
        config.callbackOtpExpiresAt = null;
      } else {
        const evidence = (parsed.data.evidence || '').trim();
        if (evidence.length < 5) {
          res.status(400).json({ error: 'Manual verification requires evidence/reference notes (min 5 chars).' });
          return;
        }
        config.callbackVerificationStatus = 'verified_manual';
        config.callbackVerificationMethod = 'manual';
        config.callbackVerificationEvidence = evidence;
        config.callbackVerifiedAt = now;
        config.callbackVerifiedBy = req.user?.name || req.user?.sub || 'Super Admin';
      }

      config.updatedAt = now;
      config.updatedBy = req.user?.sub || 'usr-0';
      const idx = mockDb.agencyVoiceConfigs.findIndex((c) => c.agencyId === agencyId);
      if (idx >= 0) mockDb.agencyVoiceConfigs[idx] = config;
      else mockDb.agencyVoiceConfigs.push(config);

      recordVoiceAudit({
        user: req.user,
        action: 'VERIFY_CALLBACK_NUMBER',
        agencyId,
        before,
        after: sanitizeVoiceConfig(config),
        ip: req.ip,
      });
      saveDatabase();

      res.json({ config: sanitizeVoiceConfig(config) });
    },
  );

  router.post(
    '/superadmin/agencies/:id/voice-calling/controlled-test',
    authenticate,
    requireRole('Super Admin'),
    async (req: AuthedRequest, res) => {
      const agencyId = sanitizeString(req.params.id);
      const agency = mockDb.agencies.find((a) => a.id === agencyId);
      if (!agency) {
        res.status(404).json({ error: 'Agency not found' });
        return;
      }

      const testTargetE164 = getControlledTestTargetE164();
      if (!testTargetE164) {
        res.status(400).json({
          error:
            'Controlled test calls are disabled until VOICE_CONTROLLED_TEST_NUMBER is configured in environment variables.',
          code: 'CONTROLLED_TEST_NUMBER_NOT_CONFIGURED',
        });
        return;
      }

      const config = getOrDefaultAgencyVoiceConfig(agencyId);
      const decision = resolveVoiceRouteAndIdentity({
        agencyId,
        callPurpose: 'test',
        requestedRoute: config.providerRoute,
        requestedCallerId: config.outboundCallerId,
        isSuperAdmin: true,
        allowReadyForTest: true,
      });

      if (!decision.allowed || !decision.outboundCallerId) {
        res.status(400).json({
          error: decision.reason || 'Route/identity is not ready for controlled test call.',
          code: decision.code || 'ROUTE_NOT_CONFIGURED',
        });
        return;
      }

      const callAttemptId = `test-${agencyId}-${Date.now()}`;
      const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
      const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';

      try {
        const record = await provider.placeCall({
          from: decision.outboundCallerId,
          to: testTargetE164,
          answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=controlled_test&callerId=${encodeURIComponent(decision.outboundCallerId)}`,
          hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=controlled_test`,
          agentId: req.user?.sub,
          agentName: req.user?.name || 'Super Admin',
        });

        record.agencyId = agencyId;
        record.idempotencyKey = callAttemptId;
        record.providerRoute = decision.providerRoute;
        record.callPurpose = 'test';
        record.legType = 'outbound_ai';
        record.providerReportedCallerId = record.from || undefined;
        record.callerIdVerified = false;

        upsertVoiceCostLedgerEntry({
          callAttemptId,
          callUuid: record.callUuid,
          agencyId,
          callPurpose: 'test',
          providerRoute: decision.providerRoute,
          legType: 'outbound_ai',
          selectedOutboundIdentity: decision.outboundCallerId,
          providerCallId: record.providerCallId || record.vobizCallUuid || null,
          providerReportedCallerId: record.from || null,
          callerIdVerified: false,
          status: record.status,
          startedAt: record.startedAt,
          costSource: 'unavailable',
        });

        const testEntry: VoiceControlledTestCall = {
          id: `vct-${crypto.randomUUID()}`,
          agencyId,
          providerRoute: decision.providerRoute,
          outboundCallerId: decision.outboundCallerId,
          testTargetNumber: maskPhoneNumber(testTargetE164),
          callAttemptId,
          providerCallId: record.providerCallId || record.vobizCallUuid || record.callUuid,
          providerReportedCallerId: record.from || null,
          callerIdVerified: Boolean(record.from),
          status: 'initiated',
          adminConfirmedDisplayedCallerId: null,
          confirmedBy: null,
          confirmedAt: null,
          errorReason: null,
          createdBy: req.user?.name || req.user?.sub || 'Super Admin',
          createdAt: new Date().toISOString(),
        };
        recordControlledTestCall(testEntry);
        saveDatabase();

        res.status(201).json({ testCall: testEntry, call: record });
      } catch (err) {
        const testEntry: VoiceControlledTestCall = {
          id: `vct-${crypto.randomUUID()}`,
          agencyId,
          providerRoute: decision.providerRoute,
          outboundCallerId: decision.outboundCallerId,
          testTargetNumber: maskPhoneNumber(testTargetE164),
          callAttemptId,
          providerCallId: null,
          providerReportedCallerId: null,
          callerIdVerified: false,
          status: 'failed',
          adminConfirmedDisplayedCallerId: null,
          confirmedBy: null,
          confirmedAt: null,
          errorReason: err instanceof Error ? err.message : 'Controlled test call failed',
          createdBy: req.user?.name || req.user?.sub || 'Super Admin',
          createdAt: new Date().toISOString(),
        };
        recordControlledTestCall(testEntry);
        saveDatabase();
        res.status(502).json({ error: testEntry.errorReason, testCall: testEntry });
      }
    },
  );

  const confirmTestSchema = z.object({
    testCallId: z.string().min(1),
    displayedCallerId: z.string().min(4),
  });

  router.post(
    '/superadmin/agencies/:id/voice-calling/confirm-test-caller-id',
    authenticate,
    requireRole('Super Admin'),
    (req: AuthedRequest, res) => {
      const agencyId = sanitizeString(req.params.id);
      const parsed = confirmTestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid confirmation payload' });
        return;
      }

      const testCall = mockDb.voiceControlledTests.find(
        (t) => t.id === parsed.data.testCallId && t.agencyId === agencyId,
      );
      if (!testCall) {
        res.status(404).json({ error: 'Controlled test call not found' });
        return;
      }

      const displayedE164 = normalizeToE164(parsed.data.displayedCallerId);
      if (!displayedE164 || displayedE164 !== testCall.outboundCallerId) {
        res.status(400).json({
          error: `Displayed caller ID (${displayedE164 || parsed.data.displayedCallerId}) does not match expected outbound identity (${testCall.outboundCallerId}). Identity remains unactivated.`,
        });
        return;
      }

      const now = new Date().toISOString();
      testCall.status = 'confirmed';
      testCall.adminConfirmedDisplayedCallerId = displayedE164;
      testCall.confirmedBy = req.user?.name || req.user?.sub || 'Super Admin';
      testCall.confirmedAt = now;
      testCall.callerIdVerified = true;

      const config = getOrDefaultAgencyVoiceConfig(agencyId);
      const before = sanitizeVoiceConfig({ ...config });
      config.outboundIdentityState = 'active';
      config.outboundIdentityProviderReported = testCall.providerReportedCallerId || displayedE164;
      config.outboundIdentityVerifiedAt = now;
      config.outboundIdentityVerifiedBy = testCall.confirmedBy;
      config.updatedAt = now;
      config.updatedBy = req.user?.sub || 'usr-0';

      const idx = mockDb.agencyVoiceConfigs.findIndex((c) => c.agencyId === agencyId);
      if (idx >= 0) mockDb.agencyVoiceConfigs[idx] = config;
      else mockDb.agencyVoiceConfigs.push(config);

      recordVoiceAudit({
        user: req.user,
        action: 'ACTIVATE_OUTBOUND_CALLER_ID',
        agencyId,
        before,
        after: sanitizeVoiceConfig(config),
        ip: req.ip,
      });
      saveDatabase();

      res.json({ config: sanitizeVoiceConfig(config), testCall });
    },
  );

  router.get(
    '/superadmin/agencies/:id/voice-costs',
    authenticate,
    requireRole('Super Admin'),
    (req, res) => {
      const agencyId = sanitizeString(req.params.id);
      const agency = mockDb.agencies.find((a) => a.id === agencyId);
      if (!agency) {
        res.status(404).json({ error: 'Agency not found' });
        return;
      }

      const comparison = computeAgencyRouteCostComparison(agencyId);
      const recentEntries = mockDb.voiceCostLedger
        .filter((e) => e.agencyId === agencyId)
        .slice(0, 50);

      res.json({
        agencyId,
        comparison,
        recentEntries,
      });
    },
  );

  router.get(
    '/superadmin/calling-permissions',
    authenticate,
    requireRole('Super Admin'),
    (_req, res) => {
      const roles = ['Agency Admin', 'Admin', 'Manager', 'Employee', 'Agent', 'FOS'] as const;
      const permissions = roles.map((role) => {
        const existing = mockDb.roleCallingPermissions.find((p) => p.role === role);
        if (existing) return existing;
        const isAdmin = role === 'Agency Admin' || role === 'Admin' || role === 'Manager';
        return {
          role,
          viewFullMobile: isAdmin,
          viewMaskedMobile: true,
          clickToCall: true,
          clickToCallAlt: true,
          copyMobile: isAdmin,
          exportMobile: isAdmin,
          editMobile: isAdmin,
          manualDial: isAdmin,
          updatedAt: new Date().toISOString(),
          updatedBy: 'system',
        };
      });
      res.json({ permissions });
    },
  );

  router.put(
    '/superadmin/calling-permissions',
    authenticate,
    requireRole('Super Admin'),
    (req: AuthedRequest, res) => {
      const schema = z.object({
        role: z.enum(['Agency Admin', 'Admin', 'Manager', 'Employee', 'Agent', 'FOS']),
        viewFullMobile: z.boolean(),
        viewMaskedMobile: z.boolean(),
        clickToCall: z.boolean(),
        clickToCallAlt: z.boolean(),
        copyMobile: z.boolean(),
        exportMobile: z.boolean(),
        editMobile: z.boolean(),
        manualDial: z.boolean(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid calling permissions payload' });
        return;
      }
      const next = {
        ...parsed.data,
        updatedAt: new Date().toISOString(),
        updatedBy: req.user?.name || req.user?.sub || 'Super Admin',
      };
      const idx = mockDb.roleCallingPermissions.findIndex((p) => p.role === parsed.data.role);
      if (idx >= 0) mockDb.roleCallingPermissions[idx] = next;
      else mockDb.roleCallingPermissions.push(next);
      saveDatabase();
      res.json({ permission: next });
    },
  );

  return router;
}
