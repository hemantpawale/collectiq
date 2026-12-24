import { Response, Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireRole, sanitizeString } from '../middleware/auth.ts';
import { canAccessCallRecord } from './access.ts';
import { decryptSecret } from './crypto.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import { TelephonyProvider } from './provider.ts';
import {
  detectAudioContainer,
  readStoredRecording,
  testRecordingStorageWritable,
} from './recordingService.ts';
import { runPreCallChecks } from './routing.ts';
import { telephonyStore } from './store.ts';
import { CallLifecycleStatus, TelephonyCallRecord } from './types.ts';
import { resolveVoiceRouteAndIdentity, upsertVoiceCostLedgerEntry } from './voiceRoutingService.ts';
import { getEffectiveCallingPermissions } from '../utils/dataVisibility.ts';
import { isAccountAssignedToEmployee, resolveCanonicalRole } from '../services/rbacPolicy.ts';

async function serveCallRecording(
  req: AuthedRequest,
  res: Response,
  call: TelephonyCallRecord | undefined,
  provider: TelephonyProvider,
): Promise<void> {
  if (!call) {
    res.status(404).json({ error: 'Call record not found' });
    return;
  }
  if (!canAccessCallRecord(req.user, call)) {
    res.status(403).json({ error: 'You can only access recordings for your own assigned number and account' });
    return;
  }
  if (call.recordingStatus === 'invalid' || call.recordingStatus === 'failed') {
    res.status(422).json({
      error: call.lastError || call.recordingValidationError || 'Call recording failed audio quality validation',
    });
    return;
  }

  const isDownload = req.query.download === '1';
  telephonyStore.recordAudit(
    req.user?.name || 'User',
    isDownload ? 'DOWNLOAD_RECORDING' : 'PLAY_RECORDING',
    call.callUuid,
  );

  let audioPayload: { buffer: Buffer; contentType: string; ext: string } | null = null;
  const diskBuf = readStoredRecording(call.recordingPath);
  if (diskBuf) {
    const detected = detectAudioContainer(diskBuf);
    audioPayload = { buffer: diskBuf, contentType: detected.contentType, ext: detected.ext };
  } else if (provider.fetchRecordingAudio) {
    audioPayload = await provider.fetchRecordingAudio(call);
  }

  if (!audioPayload) {
    const latestStatus = String(call.recordingStatus || '');
    const msg =
      latestStatus === 'invalid' || latestStatus === 'failed'
        ? call.lastError || call.recordingValidationError || 'Recording failed quality validation'
        : 'Real call recording is not available from VOBIZ for this call yet (processing or not captured).';
    res.status(latestStatus === 'invalid' || latestStatus === 'failed' ? 422 : 404).json({ error: msg });
    return;
  }

  const total = audioPayload.buffer.length;
  const disposition = isDownload ? 'attachment' : 'inline';
  res.setHeader('Content-Type', audioPayload.contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', `${disposition}; filename="${call.callUuid}.${audioPayload.ext}"`);

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (start >= total || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunk = audioPayload.buffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(chunk.length));
      res.send(chunk);
      return;
    }
  }

  res.setHeader('Content-Length', String(total));
  res.send(audioPayload.buffer);
}

export function createTelephonyRouter(provider: TelephonyProvider, io: SocketIOServer): Router {
  const router = Router();

  // Softphone config for logged-in agent (never exposes VOBIZ_AUTH_ID / VOBIZ_AUTH_TOKEN)
  router.get('/softphone-config', authenticate, async (req: AuthedRequest, res) => {
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const shouldReprovision = req.query.reprovision === '1';
    if (shouldReprovision && user) {
      telephonyStore.endpoints = telephonyStore.endpoints.filter(
        (e) => e.agentId !== user.id && e.agentName !== user.name,
      );
      if (provider.mode === 'vobiz') {
        const pass = `Sv${Math.random().toString(36).slice(2, 10)}A1`;
        const uname = `solvance${(user.id || 'u').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6)}${Date.now().toString().slice(-5)}`;
        await provider.createEndpoint(uname, pass, user.id, user.name).catch(() => undefined);
      }
    }
    let realEndpoints = telephonyStore.endpoints.filter(
      (e) => e.endpointId !== 'vobiz-ep-01' && !e.endpointId?.startsWith('mock-'),
    );
    if (realEndpoints.length === 0 && provider.ensureVobizProvisioned && process.env.PUBLIC_BASE_URL) {
      await provider.ensureVobizProvisioned(process.env.PUBLIC_BASE_URL).catch(() => undefined);
      realEndpoints = telephonyStore.endpoints.filter(
        (e) => e.endpointId !== 'vobiz-ep-01' && !e.endpointId?.startsWith('mock-'),
      );
    }
    let endpoint =
      realEndpoints.find((e) => e.agentId === user?.id || e.agentName === user?.name) || null;
    if (!endpoint && user && provider.mode === 'vobiz') {
      const pass = `Sv${Math.random().toString(36).slice(2, 10)}A1`;
      const uname = `solvance${(user.id || 'u').replace(/[^a-zA-Z0-9]/g, '').slice(-6)}${Date.now().toString().slice(-4)}`;
      const created = await provider.createEndpoint(uname, pass, user.id, user.name).catch(() => null);
      if (created) endpoint = created;
    }
    if (!endpoint) {
      endpoint = realEndpoints[0] || null;
    }

    const isSuperAdmin = user?.role === 'Super Admin';
    let liveSuperNumbers: typeof telephonyStore.numbers = [];
    if (isSuperAdmin) {
      if (telephonyStore.numbers.length === 0 && provider.syncDids) {
        await provider.syncDids().catch(() => []);
      }
      const activePool = telephonyStore.numbers.filter((n) => n.active && n.isActiveInApp !== false);
      if (activePool.length > 0) {
        liveSuperNumbers = [...activePool].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
      } else {
        const purchased = await provider.getPurchasedNumbers().catch(() => []);
        liveSuperNumbers = purchased.map((p, idx) => ({
          id: `vobiz-live-${idx + 1}`,
          e164: p.number,
          number: p.number,
          label: p.region ? `${p.number} (${p.region})` : p.number,
          region: p.region || 'India',
          status: 'active',
          campaignDefault: 'Default',
          groupDefault: 'HQ',
          applicationId: telephonyStore.applicationId,
          isActiveInApp: true,
          isDefault: idx === 0,
          active: p.active,
        }));
      }
    }

    const assignedRecord = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user?.id &&
        n.agencyId === user?.agencyId &&
        n.status === 'active',
    );
    const agencyObj = user?.agencyId
      ? mockDb.agencies.find((a) => a.id === user.agencyId)
      : null;
    const agencyPoolNumber = !isSuperAdmin && user?.agencyId
      ? mockDb.assignedNumbers.find((n) => n.agencyId === user.agencyId && n.status === 'active')?.phoneNumber ||
        agencyObj?.defaultDid ||
        null
      : null;
    const rawUserOrAgencyDid =
      assignedRecord?.phoneNumber || user?.assignedMobileNumber || agencyPoolNumber;
    const assignedNumber = rawUserOrAgencyDid ? normalizeToE164(rawUserOrAgencyDid) : null;

    const finalNumbers = isSuperAdmin
      ? liveSuperNumbers
      : assignedNumber
        ? [
            {
              id: 'assigned-did',
              number: assignedNumber,
              label: assignedNumber,
              campaignDefault: 'Assigned',
              groupDefault: user?.team || 'HQ',
              applicationId: telephonyStore.applicationId,
              active: true,
            },
          ]
        : [];

    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' },
    ];
    const turnUrl = (process.env.TURN_URL || '').trim();
    const turnUser = (process.env.TURN_USER || process.env.TURN_USERNAME || '').trim();
    const turnPass = (process.env.TURN_PASS || process.env.TURN_CREDENTIAL || '').trim();
    if (turnUrl) {
      iceServers.push({
        urls: turnUrl,
        ...(turnUser ? { username: turnUser } : {}),
        ...(turnPass ? { credential: turnPass } : {}),
      });
    }

    res.json({
      providerMode: provider.mode,
      wssUrl: process.env.VOBIZ_WSS_URL || 'wss://registrar.vobiz.ai:5063',
      iceServers,
      endpoint: endpoint
        ? {
            username: endpoint.username,
            password: decryptSecret(endpoint.password),
            sipUri: endpoint.sipUri,
            registered: endpoint.registered,
          }
        : null,
      walletBalanceInr: isSuperAdmin ? telephonyStore.walletBalanceInr : 0,
      numbers: finalNumbers,
      assignedMobileNumber: assignedNumber,
      canEditCallerId: isSuperAdmin,
      dialMode: telephonyStore.compliance.dialMode,
      callingMode: req.user?.sub ? (mockDb.users.find((u) => u.id === req.user?.sub)?.callingMode || 'vobiz') : 'vobiz',
      allowDeviceSimCalling: telephonyStore.compliance.allowDeviceSimCalling !== false,
      compliance: {
        ...telephonyStore.compliance,
        lowWalletWarningInr: isSuperAdmin ? telephonyStore.compliance.lowWalletWarningInr : 0,
      },
    });
  });

  // Update real browser SIP registration state (no fake endpoint registration)
  router.post('/softphone/registration', authenticate, (req: AuthedRequest, res) => {
    const registered = Boolean(req.body?.registered);
    const username = sanitizeString(req.body?.username || '');
    const ep =
      telephonyStore.endpoints.find((e) => (username && e.username === username) || e.agentId === req.user?.sub) ||
      telephonyStore.endpoints[0];
    if (ep) {
      ep.registered = registered;
      ep.lastRegisteredAt = new Date().toISOString();
      io.emit('softphone:registration', { username: ep.username, registered });
    }
    res.json({ ok: true, registered });
  });

  const recordDialAttemptAudit = (
    userName: string,
    targetPhone: string,
    caller: string | undefined,
    allowed: boolean,
    reason: string,
  ) => {
    const safeTarget = normalizeToE164(targetPhone) || sanitizeString(targetPhone);
    telephonyStore.recordAudit(
      userName,
      allowed ? 'DIAL_ALLOWED' : 'DIAL_BLOCKED',
      `${caller || 'no-did'} -> ${safeTarget} (${reason})`,
    );
    mockDb.auditLogs.unshift({
      id: `aud-dial-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: 'system',
      userName,
      action: allowed ? 'DIAL_ALLOWED' : 'DIAL_BLOCKED',
      entity: 'telephony',
      entityId: safeTarget,
      detailsJson: {
        callerId: caller || 'unset',
        target: safeTarget,
        reason,
      },
      createdAt: new Date().toISOString(),
    });
    if (mockDb.auditLogs.length > 300) mockDb.auditLogs.pop();
  };

  // Track real browser WebRTC call lifecycle events (vobiz-webrtc-sdk)
  const webrtcSessionSchema = z.object({
    action: z.enum(['start', 'ringing', 'connected', 'ended', 'failed']),
    callUuid: z.string().min(3),
    sipCallId: z.string().optional(),
    vobizCallUuid: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    accountId: z.string().optional(),
    dncOverrideReason: z.string().optional(),
    hangupCause: z.string().optional(),
    statusReason: z.string().optional(),
  });

  router.post('/calls/webrtc-session', authenticate, (req: AuthedRequest, res) => {
    const parsed = webrtcSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid WebRTC session payload' });
      return;
    }
    const {
      action,
      callUuid,
      sipCallId,
      vobizCallUuid,
      from,
      to,
      accountId,
      dncOverrideReason,
      hangupCause,
      statusReason,
    } = parsed.data;
    const user = mockDb.users.find((u) => u.id === req.user?.sub);

    if (action === 'start') {
      const existing = telephonyStore.calls.find(
        (c) =>
          c.callUuid === callUuid ||
          c.internalCallId === callUuid ||
          (vobizCallUuid && (c.vobizCallUuid === vobizCallUuid || c.providerCallId === vobizCallUuid)),
      );
      if (existing) {
        res.status(200).json({ call: existing });
        return;
      }

      const assignedRecord = mockDb.assignedNumbers.find(
        (n) => n.assignedUserId === user?.id && n.agencyId === user?.agencyId && n.status === 'active',
      );
      const userAgency = user?.agencyId
        ? mockDb.agencies.find((a) => a.id === user.agencyId)
        : null;
      const fallbackDid =
        assignedRecord?.phoneNumber ||
        user?.assignedMobileNumber ||
        (user?.agencyId
          ? mockDb.assignedNumbers.find((n) => n.agencyId === user.agencyId && n.status === 'active')?.phoneNumber
          : undefined) ||
        userAgency?.defaultDid;
      const enforcedCaller =
        user?.role !== 'Super Admin' && fallbackDid
          ? normalizeToE164(fallbackDid)
          : normalizeToE164(from || '');
      if (!enforcedCaller) {
        recordDialAttemptAudit(user?.name || 'Agent', to || '', undefined, false, 'Missing or invalid Caller ID DID');
        saveDatabase();
        res.status(400).json({ error: 'Select a valid VOBIZ Caller ID before placing a call.', code: 'CALLER_ID_REQUIRED' });
        return;
      }

      const check = runPreCallChecks({
        phone: to || '',
        from: enforcedCaller,
        accountId,
        agentId: user?.id,
        agentName: user?.name,
        userRole: user?.role || req.user?.role,
        agentStatus: user?.status || 'Available',
        sipRegistered: true,
        micGranted: true,
        dncOverrideReason,
      });
      if (!check.allowed || !check.e164) {
        recordDialAttemptAudit(
          user?.name || 'Agent',
          check.e164 || to || '',
          enforcedCaller,
          false,
          check.reason || 'Pre-call check failed',
        );
        saveDatabase();
        const statusCode =
          check.code === 'ROLE_PERMISSION_DENIED' || check.code === 'ALLOCATION_REQUIRED' || check.code === 'DNC_WARNING'
            ? 403
            : 400;
        res.status(statusCode).json({
          error: check.reason || 'Pre-call check failed',
          code: check.code,
          canOverride: check.canOverride,
        });
        return;
      }

      const matchingDid = telephonyStore.numbers.find((n) => n.number === enforcedCaller);
      if (telephonyStore.numbers.length > 0 && user?.role === 'Super Admin' && (!matchingDid || !matchingDid.active || matchingDid.isActiveInApp === false)) {
        const msg = `Caller ID ${enforcedCaller} is not an active owned VOBIZ DID.`;
        recordDialAttemptAudit(user?.name || 'Agent', check.e164, enforcedCaller, false, msg);
        saveDatabase();
        res.status(400).json({ error: msg, code: 'CALLER_ID_INACTIVE' });
        return;
      }
      if (matchingDid && matchingDid.attachedToApp === false) {
        const msg = `Caller ID ${enforcedCaller} is not attached to Solvance-Voice-App. Click "Attach" under Telephony Settings → Phone Numbers.`;
        recordDialAttemptAudit(user?.name || 'Agent', check.e164, enforcedCaller, false, msg);
        saveDatabase();
        res.status(400).json({ error: msg, code: 'CALLER_ID_INACTIVE' });
        return;
      }

      const account = accountId
        ? mockDb.accounts.find((a) => a.id === accountId || a.accountNumber === accountId)
        : mockDb.accounts.find(
            (a) => normalizeToE164(a.phone) === check.e164 || normalizeToE164(a.altPhone || '') === check.e164,
          );

      telephonyStore.recentCallTimestamps.push(Date.now());
      recordDialAttemptAudit(
        user?.name || 'Agent',
        check.e164,
        enforcedCaller,
        true,
        check.dncOverridden ? `DNC override: ${dncOverrideReason}` : `Dial authorized (${telephonyStore.compliance.dialMode.toUpperCase()} mode)`,
      );
      const record: TelephonyCallRecord = {
        id: `tcall-${Date.now()}`,
        callUuid,
        internalCallId: callUuid,
        providerCallId: vobizCallUuid,
        sipCallId: sipCallId || callUuid,
        vobizCallUuid,
        source: 'webrtc',
        agencyId: user?.agencyId ?? null,
        userId: user?.id,
        assignedNumberId: assignedRecord?.id,
        callerId: enforcedCaller,
        callerIdE164: enforcedCaller,
        recipientNumber: check.e164,
        direction: 'outbound',
        from: enforcedCaller,
        to: check.e164,
        maskedFrom: enforcedCaller,
        maskedTo: maskPhoneNumber(check.e164),
        accountId: account?.id,
        accountNumber: account?.accountNumber,
        customerName: account?.customerName || 'Unmatched Lead',
        overdueAmount: account?.overdueAmount,
        agentId: user?.id,
        agentName: user?.name,
        campaign: account?.campaign,
        status: 'dialing',
        startedAt: new Date().toISOString(),
        durationSec: 0,
        durationSeconds: 0,
        talkSeconds: 0,
        billsec: 0,
        billableSeconds: 0,
        providerConfirmedDuration: false,
        costInr: 0,
        recordingReady: false,
        recordingAttempts: 0,
        recordingStatus: telephonyStore.compliance.recordingEnabled ? 'pending' : 'not_recorded',
      };
      console.info(
        JSON.stringify({
          event: 'call_start',
          internalCallId: callUuid,
          providerCallId: vobizCallUuid || null,
          from: enforcedCaller,
          to: check.e164,
          agentId: user?.id || null,
        }),
      );
      telephonyStore.calls.unshift(record);
      telephonyStore.recordAudit(user?.name || 'Agent', 'WEBRTC_OUTBOUND_CALL', record.callUuid);
      io.emit('call:updated', record);
      saveDatabase();
      res.status(201).json({ call: record });
      return;
    }

    const call = telephonyStore.calls.find(
      (c) =>
        c.callUuid === callUuid ||
        c.internalCallId === callUuid ||
        c.vobizCallUuid === callUuid ||
        c.providerCallId === callUuid ||
        (vobizCallUuid && (c.vobizCallUuid === vobizCallUuid || c.providerCallId === vobizCallUuid)) ||
        (sipCallId && (c.sipCallId === sipCallId || c.callUuid === sipCallId)),
    );
    if (!call) {
      res.status(404).json({ error: 'WebRTC call session not found' });
      return;
    }

    if (sipCallId && !call.sipCallId) call.sipCallId = sipCallId;
    if (vobizCallUuid && !call.vobizCallUuid) call.vobizCallUuid = vobizCallUuid;
    if (vobizCallUuid && !call.providerCallId) call.providerCallId = vobizCallUuid;

    if (action === 'ringing') {
      if (['initiating', 'dialing', 'ready'].includes(call.status)) {
        call.status = 'ringing';
      }
      io.emit('call:updated', call);
      res.json({ call });
      return;
    }

    if (action === 'connected') {
      call.status = 'in-progress';
      if (!call.answeredAt) {
        call.answeredAt = new Date().toISOString();
      }
      io.emit('call:updated', call);
      saveDatabase();
      res.json({ call });
      return;
    }

    // ended / failed
    const nowIso = new Date().toISOString();
    call.endedAt = call.endedAt || nowIso;
    if (hangupCause) call.hangupCause = sanitizeString(hangupCause);

    if (call.answeredAt) {
      if (!call.providerConfirmedDuration) {
        const talkSeconds = Math.max(0, Math.round((Date.parse(call.endedAt) - Date.parse(call.answeredAt)) / 1000));
        call.talkSeconds = talkSeconds;
        call.durationSec = talkSeconds;
        call.durationSeconds = talkSeconds;
        call.billsec = talkSeconds;
        call.billableSeconds = talkSeconds;
      }
      call.status = 'completed';
      const isAlreadyAvailable = call.recordingStatus === 'available' || call.recordingStatus === 'ready';
      const isAlreadyFailed = call.recordingStatus === 'failed' || call.recordingStatus === 'invalid';
      if ((call.talkSeconds || 0) > 0 && telephonyStore.compliance.recordingEnabled && !isAlreadyAvailable && !isAlreadyFailed) {
        call.recordingStatus = 'processing';
      } else if ((call.talkSeconds || 0) === 0 && !isAlreadyAvailable) {
        call.recordingStatus = 'not_recorded';
      }
    } else {
      if (!call.providerConfirmedDuration) {
        call.talkSeconds = 0;
        call.durationSec = 0;
        call.durationSeconds = 0;
        call.billsec = 0;
        call.billableSeconds = 0;
      }
      const reasonLower = (statusReason || hangupCause || '').toLowerCase();
      let terminal: CallLifecycleStatus = call.direction === 'inbound' ? 'missed' : 'no_answer';
      if (reasonLower.includes('busy')) terminal = 'busy';
      else if (reasonLower.includes('reject') || reasonLower.includes('declin')) terminal = 'rejected';
      else if (action === 'failed' || reasonLower.includes('fail') || reasonLower.includes('error')) terminal = 'failed';
      call.status = terminal;
      if (call.recordingStatus !== 'available' && call.recordingStatus !== 'ready') {
        call.recordingStatus = 'not_recorded';
        call.recordingReady = false;
      }
    }
    io.emit('call:ended', call);
    saveDatabase();
    res.json({ call });
  });

  // Strict 1-to-1 Caller ID endpoint for Softphone
  router.get('/softphone/caller-id', authenticate, (req: AuthedRequest, res) => {
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const activeDid = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user.id &&
        n.agencyId === user.agencyId &&
        n.status === 'active',
    );
    res.json({
      callerId: activeDid?.phoneNumber ? normalizeToE164(activeDid.phoneNumber) : null,
      agencyId: user.agencyId,
      userId: user.id,
    });
  });

  router.get('/my-permissions', authenticate, (req: AuthedRequest, res) => {
    res.json({ permissions: getEffectiveCallingPermissions(req.user?.role) });
  });

  // Optional per-user switch between VoBiz (default) and Device SIM (tel:) to save VoBiz credits
  router.patch('/my-calling-mode', authenticate, (req: AuthedRequest, res) => {
    const mode = req.body?.callingMode === 'device_sim' ? 'device_sim' : 'vobiz';
    if (mode === 'device_sim' && telephonyStore.compliance.allowDeviceSimCalling === false) {
      res.status(403).json({ error: 'Device SIM calling is disabled by administrator.' });
      return;
    }
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    user.callingMode = mode;
    saveDatabase();
    res.json({ callingMode: mode });
  });

  router.patch(
    '/users/:id/calling-mode',
    authenticate,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const targetUser = mockDb.users.find((u) => u.id === req.params.id);
      if (!targetUser) {
        res.status(404).json({ error: 'User not found' });
        return;
      }
      if (req.user?.role !== 'Super Admin' && targetUser.agencyId !== req.user?.agencyId) {
        res.status(403).json({ error: 'Cross-agency user update denied' });
        return;
      }
      const mode = req.body?.callingMode === 'device_sim' ? 'device_sim' : 'vobiz';
      targetUser.callingMode = mode;
      saveDatabase();
      res.json({ userId: targetUser.id, callingMode: mode });
    },
  );

  // Device SIM (tel:) call log & URI resolver (₹0 VoBiz credits, requires viewFullMobile permission)
  router.post('/calls/device-sim-log', authenticate, (req: AuthedRequest, res) => {
    if (telephonyStore.compliance.allowDeviceSimCalling === false) {
      res.status(403).json({ error: 'Device SIM calling is disabled by administrator.' });
      return;
    }
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const perms = getEffectiveCallingPermissions(user?.role || req.user?.role);
    const accountId = sanitizeString(req.body?.accountId);
    const contactType = req.body?.contactType === 'alt' ? 'alt' : 'primary';
    const rawTo = sanitizeString(req.body?.to);

    let destination = rawTo;
    let account = undefined as (typeof mockDb.accounts)[number] | undefined;

    if (accountId) {
      account = mockDb.accounts.find((a) => !a.deletedAt && (a.id === accountId || a.accountNumber === accountId));
      if (!account) {
        res.status(404).json({ error: 'Account not found' });
        return;
      }
      const userAgencyId = req.user?.role === 'Super Admin' ? null : (user?.agencyId || req.user?.agencyId || 'ag-1');
      if (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId) {
        res.status(403).json({ error: 'Cross-agency account access denied' });
        return;
      }
      if (
        resolveCanonicalRole(user?.role || req.user?.role) === 'EMPLOYEE' &&
        !isAccountAssignedToEmployee(account, user?.id || req.user?.sub || '', user?.name || req.user?.name || '')
      ) {
        res.status(403).json({ error: 'Account is not allocated to your user account' });
        return;
      }
      if (!perms.viewFullMobile) {
        res.status(403).json({
          error: 'Device SIM calling requires full mobile number visibility permission. Switch to VoBiz WebRTC to call masked numbers.',
          code: 'FULL_MOBILE_PERMISSION_REQUIRED',
        });
        return;
      }
      destination = contactType === 'alt' ? account.altPhone || '' : account.phone;
    }

    const e164 = normalizeToE164(destination);
    if (!e164) {
      res.status(400).json({ error: 'Valid 10-digit or +91 phone number required for Device SIM calling.' });
      return;
    }

    const callUuid = `sim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const record: TelephonyCallRecord = {
      id: callUuid,
      callUuid,
      internalCallId: callUuid,
      source: 'device_sim',
      agencyId: user?.agencyId ?? null,
      userId: user?.id,
      direction: 'outbound',
      from: user?.personalMobile || 'Device SIM',
      to: e164,
      maskedFrom: user?.personalMobile || 'Device SIM',
      maskedTo: maskPhoneNumber(e164),
      accountId: account?.id,
      accountNumber: account?.accountNumber,
      customerName: account?.customerName,
      overdueAmount: account?.overdueAmount,
      agentId: user?.id,
      agentName: user?.name,
      campaign: account?.campaign,
      status: 'in-progress',
      startedAt: nowIso,
      durationSec: 0,
      billsec: 0,
      costInr: 0,
      callCost: 0,
      recordingReady: false,
      recordingStatus: 'not_recorded',
    };
    telephonyStore.calls.unshift(record);
    telephonyStore.recordAudit(user?.name || 'Agent', 'DEVICE_SIM_CALL', `${callUuid} -> ${maskPhoneNumber(e164)}`);
    saveDatabase();

    res.status(201).json({
      call: record,
      telUri: `tel:${e164}`,
    });
  });

  // Server-mediated Click-to-Call by opaque accountId (never exposes masked destination to client)
  const dialAccountSchema = z.object({
    accountId: z.string().min(1),
    contactType: z.enum(['primary', 'alt']).default('primary'),
    dncOverrideReason: z.string().optional(),
  });

  router.post('/calls/dial-account', authenticate, async (req: AuthedRequest, res) => {
    const parsed = dialAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid account dial request' });
      return;
    }
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const perms = getEffectiveCallingPermissions(user?.role || req.user?.role);
    if (parsed.data.contactType === 'alt' ? !perms.clickToCallAlt : !perms.clickToCall) {
      res.status(403).json({
        error: `Click-to-call (${parsed.data.contactType}) is disabled for your role.`,
        code: 'CLICK_TO_CALL_DISABLED',
      });
      return;
    }

    const account = mockDb.accounts.find(
      (a) => !a.deletedAt && (a.id === parsed.data.accountId || a.accountNumber === parsed.data.accountId),
    );
    if (!account) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    const userAgencyId = req.user?.role === 'Super Admin' ? null : (user?.agencyId || req.user?.agencyId || 'ag-1');
    if (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId) {
      res.status(403).json({ error: 'Cross-agency account dialing denied' });
      return;
    }
    if (
      resolveCanonicalRole(user?.role || req.user?.role) === 'EMPLOYEE' &&
      !isAccountAssignedToEmployee(account, user?.id || req.user?.sub || '', user?.name || req.user?.name || '')
    ) {
      res.status(403).json({ error: 'Account is not allocated to your user account' });
      return;
    }

    const rawDest = parsed.data.contactType === 'alt' ? account.altPhone || '' : account.phone;
    const assignedRecord = mockDb.assignedNumbers.find(
      (n) => n.assignedUserId === user?.id && n.agencyId === user?.agencyId && n.status === 'active',
    );
    const userAgency = user?.agencyId ? mockDb.agencies.find((a) => a.id === user.agencyId) : null;
    const callerId = normalizeToE164(
      assignedRecord?.phoneNumber ||
        user?.assignedMobileNumber ||
        userAgency?.defaultDid ||
        process.env.VOBIZ_CALLER_ID ||
        '',
    );
    if (!callerId) {
      res.status(400).json({ error: 'No active caller ID assigned to your account.', code: 'CALLER_ID_REQUIRED' });
      return;
    }

    const check = runPreCallChecks({
      phone: rawDest,
      from: callerId,
      accountId: account.id,
      agentId: user?.id,
      agentName: user?.name,
      userRole: user?.role || req.user?.role,
      agentStatus: user?.status || 'Available',
      sipRegistered: true,
      micGranted: true,
      dncOverrideReason: parsed.data.dncOverrideReason,
    });
    if (!check.allowed || !check.e164) {
      recordDialAttemptAudit(
        user?.name || 'Agent',
        check.e164 || 'masked-account',
        callerId,
        false,
        check.reason || 'Pre-call check failed',
      );
      saveDatabase();
      res.status(check.code === 'DNC_WARNING' || check.code === 'ALLOCATION_REQUIRED' ? 403 : 400).json({
        error: check.reason || 'Pre-call check failed',
        code: check.code,
        canOverride: check.canOverride,
      });
      return;
    }

    const routeDecision = resolveVoiceRouteAndIdentity({
      agencyId: user?.agencyId || null,
      callPurpose: 'collections',
      requestedCallerId: callerId,
      isSuperAdmin: user?.role === 'Super Admin',
    });
    if (!routeDecision.allowed) {
      res.status(403).json({ error: routeDecision.reason, code: routeDecision.code });
      return;
    }

    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';
    try {
      const record = await provider.placeCall({
        from: callerId,
        to: check.e164,
        answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=click_to_call`,
        hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=click_to_call`,
        accountId: account.id,
        accountNumber: account.accountNumber,
        customerName: account.customerName,
        overdueAmount: account.overdueAmount,
        agentId: user?.id,
        agentName: user?.name,
        campaign: account.campaign,
      });
      record.agencyId = user?.agencyId ?? null;
      record.userId = user?.id;
      record.assignedNumberId = assignedRecord?.id;
      record.callerId = record.from;
      record.providerRoute = routeDecision.providerRoute;
      record.callPurpose = routeDecision.callPurpose;
      record.legType = 'outbound_agent';
      saveDatabase();

      const safeCall = perms.viewFullMobile
        ? record
        : {
            ...record,
            to: record.maskedTo,
            recipientNumber: record.maskedTo,
          };
      res.status(201).json({ call: safeCall });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to initiate call' });
    }
  });

  // Live VOBIZ purchased numbers list (Super Admin only)
  router.get('/vobiz-numbers', authenticate, requireRole('Super Admin'), async (_req, res) => {
    const purchased = await provider.getPurchasedNumbers();
    const enriched = purchased.map((p) => {
      const assigned = mockDb.assignedNumbers.find(
        (n) => n.phoneNumber === p.number && n.status === 'active',
      );
      return {
        ...p,
        assignedAgencyId: assigned?.agencyId || null,
        assignedUserId: assigned?.assignedUserId || null,
      };
    });
    res.json({ numbers: enriched });
  });

  // Clean legacy stub call records that have no real audio/UUIDs
  router.post('/calls/purge-legacy-stubs', authenticate, requireRole('Super Admin'), (_req, res) => {
    const before = telephonyStore.calls.length;
    telephonyStore.calls = telephonyStore.calls.filter(
      (c) => Boolean(c.recordingPath) || c.source === 'webrtc' || c.recordingStatus === 'ready',
    );
    const removed = before - telephonyStore.calls.length;
    saveDatabase();
    res.json({ removed, remaining: telephonyStore.calls.length });
  });

  router.use('/dids', createDidRouter(provider));

  // Wallet balance & prepaid safeguards (Super Admin exclusive)
  router.get('/balance', authenticate, requireRole('Super Admin'), async (_req, res) => {
    try {
      const info = await provider.getAccountBalance('INR');
      res.json({
        ...info,
        lowWarningInr: telephonyStore.compliance.lowWalletWarningInr,
        minBalanceInr: telephonyStore.compliance.minWalletBalanceInr,
      });
    } catch (err) {
      res.json({
        balanceInr: telephonyStore.walletBalanceInr,
        availableBalance: telephonyStore.walletBalanceInr,
        reservedFunds: 0,
        promotionalBalance: 0,
        currency: 'INR',
        lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
        status: 'active',
        lowWarningInr: telephonyStore.compliance.lowWalletWarningInr,
        minBalanceInr: telephonyStore.compliance.minWalletBalanceInr,
        error: err instanceof Error ? err.message : 'Unable to fetch live balance',
      });
    }
  });

  // Voice Credits & Per-Admin Usage Monitoring (Super Admin exclusive)
  router.get('/credits-usage', authenticate, requireRole('Super Admin'), async (req, res) => {
    const range = sanitizeString(req.query.range) || 'month';
    const fromParam = sanitizeString(req.query.from);
    const toParam = sanitizeString(req.query.to);

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    let fromDate = fromParam;
    const toDate = toParam || todayStr;
    if (!fromDate) {
      if (range === 'today') {
        fromDate = todayStr;
      } else if (range === 'week') {
        fromDate = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      } else {
        fromDate = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      }
    }

    let balanceDetails = {
      balanceInr: telephonyStore.walletBalanceInr,
      availableBalance: telephonyStore.walletBalanceInr,
      reservedFunds: 0,
      promotionalBalance: 0,
      currency: 'INR',
      lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
      status: 'active',
    };
    let transactions: Awaited<ReturnType<typeof provider.getTransactions>> = [];
    let vobizError: string | null = null;

    try {
      const [bal, txs] = await Promise.all([
        provider.getAccountBalance('INR'),
        provider.getTransactions().catch(() => []),
      ]);
      balanceDetails = bal;
      transactions = txs;
    } catch (err) {
      vobizError = err instanceof Error ? err.message : 'Using cached balance';
    }

    const inRange = (iso?: string) => {
      if (!iso) return true;
      const d = iso.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    const rangedCalls = telephonyStore.calls.filter((c) => inRange(c.startedAt));
    const rangedDebits = transactions.filter(
      (t) => t.type.toLowerCase().startsWith('debit') && inRange(t.createdAt),
    );
    const txDebitSum = rangedDebits.reduce((s, t) => s + t.amount, 0);
    const callCostSum = rangedCalls.reduce((s, c) => s + (c.costInr || 0), 0);
    const totalCreditsUsed = Number((txDebitSum > 0 ? txDebitSum : callCostSum).toFixed(2));

    const adminUsers = mockDb.users.filter((u) => u.role !== 'Super Admin');
    const perAdmin = adminUsers.map((u) => {
      const assignedRec = mockDb.assignedNumbers.find(
        (n) => n.assignedUserId === u.id && n.status === 'active',
      );
      const assignedNorm = assignedRec?.phoneNumber
        ? normalizeToE164(assignedRec.phoneNumber)
        : u.assignedMobileNumber
          ? normalizeToE164(u.assignedMobileNumber)
          : null;
      const userCalls = rangedCalls.filter((c) => {
        if (c.userId || c.agentId) {
          return c.userId === u.id || c.agentId === u.id;
        }
        if (assignedRec && c.assignedNumberId) {
          return c.assignedNumberId === assignedRec.id;
        }
        return false;
      });
      const totalCalls = userCalls.length;
      const totalDurationSec = userCalls.reduce((s, c) => s + (c.durationSec || 0), 0);
      const totalCreditsUsedInr = Number(
        userCalls.reduce((s, c) => s + (c.callCost ?? c.costInr ?? 0), 0).toFixed(2),
      );
      const avgCostPerCallInr = totalCalls ? Number((totalCreditsUsedInr / totalCalls).toFixed(2)) : 0;
      return {
        userId: u.id,
        agencyId: u.agencyId,
        name: u.name,
        email: u.email,
        role: u.role,
        assignedMobileNumber: assignedNorm || 'Unassigned',
        assignedNumberId: assignedRec?.id || null,
        totalCalls,
        totalDurationSec,
        totalCreditsUsedInr,
        avgCostPerCallInr,
      };
    });

    const perAgency = mockDb.agencies.map((agency) => {
      const agencyEmployees = perAdmin.filter((u) => u.agencyId === agency.id);
      const agencyUserIds = new Set(agencyEmployees.map((u) => u.userId));
      const agencyCalls = rangedCalls.filter(
        (c) => c.agencyId === agency.id || (c.userId && agencyUserIds.has(c.userId)) || (c.agentId && agencyUserIds.has(c.agentId)),
      );
      const totalCalls = agencyCalls.length;
      const totalDurationSec = agencyCalls.reduce((s, c) => s + (c.durationSec || 0), 0);
      const totalCreditsUsedInr = Number(
        agencyCalls.reduce((s, c) => s + (c.callCost ?? c.costInr ?? 0), 0).toFixed(2),
      );
      const avgCostPerCallInr = totalCalls ? Number((totalCreditsUsedInr / totalCalls).toFixed(2)) : 0;
      const usedSeats = mockDb.users.filter(
        (u) => u.agencyId === agency.id && u.active && u.role !== 'Agency Admin' && u.role !== 'Admin',
      ).length;
      const assignedNumbersCount = mockDb.assignedNumbers.filter(
        (n) => n.agencyId === agency.id && n.status !== 'released',
      ).length;
      return {
        agencyId: agency.id,
        agencyName: agency.agencyName,
        status: agency.status,
        maxSeats: agency.maxSeats,
        usedSeats,
        assignedNumbersCount,
        totalCalls,
        totalDurationSec,
        totalCreditsUsedInr,
        avgCostPerCallInr,
        employees: agencyEmployees,
      };
    });

    const threshold = telephonyStore.compliance.lowWalletWarningInr;
    const lowCreditAlert = balanceDetails.availableBalance < threshold;
    if (lowCreditAlert) {
      const alreadyNotified = mockDb.notifications.some(
        (n) => !n.read && n.title === 'Low Voice Credits Alert',
      );
      if (!alreadyNotified) {
        mockDb.notifications.unshift({
          id: `ntf-low-credit-${Date.now()}`,
          title: 'Low Voice Credits Alert',
          message: `Low Voice Credits: Your available balance is ₹${balanceDetails.availableBalance.toFixed(2)} (threshold ₹${threshold}). Please recharge your VOBIZ account to avoid call interruptions.`,
          severity: 'warning',
          read: false,
          createdAt: new Date().toISOString(),
        });
        io.emit('badge:counts', mockDb.getBadgeCounts());
      }
      io.emit('credits:low', {
        availableBalance: balanceDetails.availableBalance,
        threshold,
      });
    }

    res.json({
      range: { fromDate, toDate, preset: range },
      balance: {
        ...balanceDetails,
        configuredThreshold: threshold,
      },
      totalCreditsUsed,
      lowCreditAlert,
      perAgency,
      perAdmin,
      transactions: transactions.slice(0, 30),
      vobizError,
    });
  });

  // Setup Vobiz Application
  router.post('/application/setup', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';
    try {
      const result = await provider.setupApplication(
        `${publicBase}/webhooks/vobiz${secret}/answer`,
        `${publicBase}/webhooks/vobiz${secret}/hangup`,
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Application setup failed' });
    }
  });

  // Create lead from unknown incoming caller
  router.post('/leads', authenticate, (req: AuthedRequest, res) => {
    const schema = z.object({
      customerName: z.string().min(2),
      phone: z.string().min(6),
      city: z.string().default('Mumbai'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid lead details' });
      return;
    }
    const e164 = normalizeToE164(parsed.data.phone) || parsed.data.phone;
    const newAcc = {
      id: `acc-${Date.now()}`,
      accountNumber: `AC-${Math.floor(20261000 + Math.random() * 8999)}`,
      customerName: sanitizeString(parsed.data.customerName),
      crNumber: `CR-${Math.floor(901000 + Math.random() * 8999)}`,
      phone: e164,
      altPhone: e164,
      email: 'lead@solvance.invalid',
      address: parsed.data.city,
      city: sanitizeString(parsed.data.city),
      source: 'Inbound Call',
      campaign: 'Inbound-Leads',
      group: 'North-A',
      bucket: 'B0 (1-30)',
      tcl: 'TCL-Standard',
      fosId: 'fos-1',
      fosName: 'Vikram Singh',
      agentId: req.user?.sub || 'usr-1',
      agentName: req.user?.name || 'Aarav Mehta',
      principalAmount: 0,
      overdueAmount: 0,
      ptpAmount: 0,
      dpd: 0,
      disposition: 'CBK' as const,
      dpCode: 'CBK-1',
      vintage: '0-3M',
      lastContactedAt: new Date().toISOString(),
      nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
      status: 'Active' as const,
    };
    mockDb.accounts.unshift(newAcc);
    res.status(201).json({ account: newAcc });
  });

  // Outbound call
  const outboundSchema = z.object({
    to: z.string().min(3),
    from: z.string().optional(),
    accountId: z.string().optional(),
    sipRegistered: z.boolean().optional(),
    micGranted: z.boolean().optional(),
    dncOverrideReason: z.string().optional(),
    idempotencyKey: z.string().max(120).optional(),
    lenderId: z.string().max(80).optional(),
    callPurpose: z.enum(['collections', 'reminder', 'regulated_1600', 'service', 'test']).optional(),
    providerRoute: z.enum(['vobiz', 'jiobusiness_sip']).optional(),
  });

  router.post('/calls/outbound', authenticate, async (req: AuthedRequest, res) => {
    const parsed = outboundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid outbound call request' });
      return;
    }

    const user = mockDb.users.find((u) => u.id === req.user?.sub);

    if (parsed.data.idempotencyKey) {
      const existingCall = telephonyStore.calls.find(
        (c) =>
          c.idempotencyKey === parsed.data.idempotencyKey &&
          (c.agencyId || null) === (user?.agencyId || null),
      );
      if (existingCall) {
        res.status(200).json({ call: existingCall, deduplicated: true });
        return;
      }
    }
    const assignedRecord = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user?.id &&
        n.agencyId === user?.agencyId &&
        n.status === 'active',
    );
    const userAssignedNumber = assignedRecord?.phoneNumber || null;

    if (
      (user?.role === 'Admin' || user?.role === 'Agency Admin' || user?.role === 'Employee') &&
      !userAssignedNumber
    ) {
      recordDialAttemptAudit(
        user?.name || 'Agent',
        parsed.data.to,
        undefined,
        false,
        'No active mobile number assigned to user',
      );
      saveDatabase();
      res.status(403).json({
        error: 'No mobile number assigned to your account. To update or change your assigned mobile number, please contact your Super Admin.',
        code: 'CALLER_ID_REQUIRED',
      });
      return;
    }

    const requestedCallerId = normalizeToE164(
      String(parsed.data.from || req.body.callerId || ''),
    );
    const callerId =
      user?.role !== 'Super Admin' && userAssignedNumber
        ? normalizeToE164(userAssignedNumber)
        : requestedCallerId;

    if (!callerId) {
      recordDialAttemptAudit(user?.name || 'Agent', parsed.data.to, undefined, false, 'Caller ID missing/invalid');
      saveDatabase();
      res.status(400).json({ error: 'Please select a valid VOBIZ Caller ID before placing a call.', code: 'CALLER_ID_REQUIRED' });
      return;
    }

    const routeDecision = resolveVoiceRouteAndIdentity({
      agencyId: user?.agencyId || null,
      lenderId: parsed.data.lenderId || null,
      callPurpose: parsed.data.callPurpose || 'collections',
      requestedRoute: parsed.data.providerRoute,
      requestedCallerId: callerId,
      isSuperAdmin: user?.role === 'Super Admin',
    });
    if (!routeDecision.allowed) {
      recordDialAttemptAudit(
        user?.name || 'Agent',
        parsed.data.to,
        callerId,
        false,
        routeDecision.reason || 'Voice route policy blocked call',
      );
      saveDatabase();
      res.status(routeDecision.code === 'ROUTE_NOT_CONFIGURED' ? 400 : 403).json({
        error: routeDecision.reason,
        code: routeDecision.code,
      });
      return;
    }

    const check = runPreCallChecks({
      phone: parsed.data.to,
      from: callerId,
      accountId: parsed.data.accountId,
      agentId: user?.id,
      agentName: user?.name,
      userRole: user?.role || req.user?.role,
      agentStatus: user?.status || 'Available',
      sipRegistered: parsed.data.sipRegistered ?? true,
      micGranted: parsed.data.micGranted ?? true,
      dncOverrideReason: parsed.data.dncOverrideReason,
    });

    if (!check.allowed || !check.e164) {
      recordDialAttemptAudit(
        user?.name || 'Agent',
        check.e164 || parsed.data.to,
        callerId,
        false,
        check.reason || 'Pre-call check failed',
      );
      saveDatabase();
      const statusCode =
        check.code === 'ROLE_PERMISSION_DENIED' || check.code === 'ALLOCATION_REQUIRED' || check.code === 'DNC_WARNING'
          ? 403
          : 400;
      res.status(statusCode).json({ error: check.reason || 'Pre-call check failed', code: check.code, canOverride: check.canOverride });
      return;
    }
    telephonyStore.recentCallTimestamps.push(Date.now());
    recordDialAttemptAudit(
      user?.name || 'Agent',
      check.e164,
      callerId,
      true,
      check.dncOverridden ? `DNC override: ${parsed.data.dncOverrideReason}` : `Dial authorized (${telephonyStore.compliance.dialMode.toUpperCase()} mode)`,
    );

    const account = parsed.data.accountId
      ? mockDb.accounts.find((a) => a.id === parsed.data.accountId || a.accountNumber === parsed.data.accountId)
      : mockDb.accounts.find(
          (a) => normalizeToE164(a.phone) === check.e164 || normalizeToE164(a.altPhone || '') === check.e164,
        );

    const source = req.body.source === 'softphone' ? 'softphone' : 'api';
    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';

    try {
      const record = await provider.placeCall({
        from: callerId,
        to: check.e164,
        answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=${source}&callerId=${encodeURIComponent(callerId)}`,
        hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=${source}`,
        accountId: account?.id,
        accountNumber: account?.accountNumber,
        customerName: account?.customerName,
        overdueAmount: account?.overdueAmount,
        agentId: user?.id,
        agentName: user?.name,
        campaign: account?.campaign,
      });
      record.agencyId = user?.agencyId ?? null;
      record.userId = user?.id;
      record.assignedNumberId = assignedRecord?.id;
      record.callerId = record.from;
      record.recipientNumber = record.to;
      record.durationSeconds = record.durationSec;
      record.callCost = record.costInr;
      record.idempotencyKey = parsed.data.idempotencyKey || `attempt-${record.callUuid}`;
      record.providerRoute = routeDecision.providerRoute;
      record.lenderId = parsed.data.lenderId;
      record.callPurpose = routeDecision.callPurpose;
      record.legType = source === 'softphone' ? 'outbound_agent' : 'outbound_ai';
      record.providerReportedCallerId = record.from;
      record.callerIdVerified = routeDecision.callerIdVerified;
      upsertVoiceCostLedgerEntry({
        callAttemptId: record.idempotencyKey,
        callUuid: record.callUuid,
        agencyId: user?.agencyId || 'ag-1',
        lenderId: parsed.data.lenderId || null,
        callPurpose: routeDecision.callPurpose,
        providerRoute: routeDecision.providerRoute,
        legType: record.legType,
        selectedOutboundIdentity: routeDecision.outboundCallerId || callerId,
        providerCallId: record.providerCallId || record.vobizCallUuid || null,
        providerReportedCallerId: record.from || null,
        callerIdVerified: routeDecision.callerIdVerified,
        status: record.status,
        startedAt: record.startedAt,
        costSource: typeof record.costInr === 'number' && record.costInr > 0 ? 'provider_actual' : 'unavailable',
        telecomCostInr: typeof record.costInr === 'number' && record.costInr > 0 ? record.costInr : null,
      });
      telephonyStore.recordAudit(user?.name || 'Agent', 'OUTBOUND_CALL', record.callUuid);
      saveDatabase();
      res.status(201).json({ call: record });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to place call' });
    }
  });

  // Answer / Reject incoming call (mock/browser sync)
  router.post('/calls/:callUuid/answer', authenticate, (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    call.status = 'in-progress';
    call.answeredAt = new Date().toISOString();
    call.agentId = req.user?.sub || call.agentId;
    call.agentName = req.user?.name || call.agentName;
    io.emit('call:updated', call);
    res.json({ call });
  });

  router.post('/calls/:callUuid/reject', authenticate, async (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    call.status = 'missed';
    call.endedAt = new Date().toISOString();
    call.hangupCause = 'CALL_REJECTED';

    mockDb.tasks.unshift({
      id: `tsk-rej-${Date.now()}`,
      title: `Missed call callback: ${call.customerName || call.maskedFrom}`,
      description: `Rejected/missed inbound call (${call.maskedFrom}).`,
      column: 'todo',
      priority: 'High',
      assignee: req.user?.name || 'Rohan Verma',
      accountNumber: call.accountNumber || 'NEW-LEAD',
      dueDate: new Date().toISOString().slice(0, 10),
      tags: ['Missed Call', 'Callback'],
    });
    mockDb.notifications.unshift({
      id: `ntf-rej-${Date.now()}`,
      title: 'Missed Inbound Call',
      message: `Call from ${call.customerName || call.maskedFrom} was missed. Callback task created.`,
      accountNumber: call.accountNumber,
      severity: 'warning',
      read: false,
      createdAt: new Date().toISOString(),
    });
    io.emit('badge:counts', mockDb.getBadgeCounts());
    io.emit('call:missed', call);
    res.json({ call });
  });

  router.post('/calls/:callUuid/hangup', authenticate, async (req, res) => {
    await provider.hangup(String(req.params.callUuid));
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    res.json({ call });
  });

  router.post('/calls/:callUuid/hold', authenticate, async (req, res) => {
    const onHold = Boolean(req.body.onHold);
    await provider.hold(String(req.params.callUuid), onHold);
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    res.json({ call });
  });

  router.post('/calls/:callUuid/transfer', authenticate, async (req: AuthedRequest, res) => {
    const schema = z.object({ target: z.string().min(2), mode: z.enum(['blind', 'attended']).default('blind') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid transfer target' });
      return;
    }
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    const agencyId = call?.agencyId || req.user?.agencyId || null;
    if (agencyId) {
      const voiceCfg = mockDb.agencyVoiceConfigs.find((c) => c.agencyId === agencyId);
      if (voiceCfg && voiceCfg.transferRequirePolicy && !voiceCfg.transferEnabled) {
        res.status(403).json({
          error: 'Human transfer is disabled by agency voice policy.',
          code: 'TRANSFER_DISABLED',
        });
        return;
      }
      if (voiceCfg?.transferEnabled && voiceCfg.transferDestination) {
        const normalizedTarget = normalizeToE164(parsed.data.target);
        if (normalizedTarget && normalizedTarget !== voiceCfg.transferDestination) {
          res.status(403).json({
            error: `Transfer target must match the agency's approved transfer destination (${voiceCfg.transferDestination}).`,
            code: 'TRANSFER_TARGET_UNAPPROVED',
          });
          return;
        }
      }
    }
    await provider.transfer(String(req.params.callUuid), parsed.data.target, parsed.data.mode);
    if (call) {
      const transferLegUuid = `xfer-${call.callUuid}-${Date.now()}`;
      const transferLeg: TelephonyCallRecord = {
        ...call,
        callUuid: transferLegUuid,
        internalCallId: transferLegUuid,
        parentCallUuid: call.callUuid,
        legType: 'human_transfer',
        to: normalizeToE164(parsed.data.target) || parsed.data.target,
        maskedTo: maskPhoneNumber(parsed.data.target),
        status: 'initiating',
        startedAt: new Date().toISOString(),
        durationSec: 0,
        billsec: 0,
        costInr: 0,
        recordingReady: false,
      };
      telephonyStore.calls.unshift(transferLeg);
      upsertVoiceCostLedgerEntry({
        callAttemptId: transferLegUuid,
        callUuid: transferLegUuid,
        parentCallUuid: call.callUuid,
        agencyId: call.agencyId || 'ag-1',
        lenderId: call.lenderId || null,
        callPurpose: call.callPurpose || 'collections',
        providerRoute: call.providerRoute || 'vobiz',
        legType: 'human_transfer',
        selectedOutboundIdentity: call.callerId || call.from,
        status: 'initiating',
        startedAt: transferLeg.startedAt,
        costSource: 'unavailable',
      });
      saveDatabase();
    }
    res.json({ call });
  });

  router.post('/calls/:callUuid/dtmf', authenticate, async (req, res) => {
    const digits = sanitizeString(req.body.digits);
    if (!/^[0-9*#]+$/.test(digits)) {
      res.status(400).json({ error: 'Invalid DTMF digits' });
      return;
    }
    await provider.sendDigits(String(req.params.callUuid), digits);
    res.json({ ok: true });
  });

  // After-Call Wrap-Up (disposition & optional remark)
  const wrapupSchema = z.object({
    disposition: z.string().min(2),
    notes: z.string().trim().optional().default(''),
    nextActionDate: z.string().optional(),
  });

  router.post('/calls/:callUuid/wrapup', authenticate, (req: AuthedRequest, res) => {
    const parsed = wrapupSchema.safeParse(req.body);
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === req.params.callUuid || c.vobizCallUuid === req.params.callUuid,
    );
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: 'Please select a valid call disposition.' });
      return;
    }

    call.disposition = parsed.data.disposition as TelephonyCallRecord['disposition'];
    call.wrapUpNotes = sanitizeString(parsed.data.notes || '');
    call.nextActionDate = parsed.data.nextActionDate;

    const actor = req.user?.name || call.agentName || 'Agent';
    const now = new Date().toISOString();

    if (call.accountId) {
      const account = mockDb.accounts.find((a) => a.id === call.accountId);
      if (account) {
        if (['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'].includes(parsed.data.disposition)) {
          account.disposition = parsed.data.disposition as typeof account.disposition;
        }
        account.lastContactedAt = now;
        if (parsed.data.nextActionDate) {
          account.nextFollowUpAt = new Date(parsed.data.nextActionDate).toISOString();
        }
        mockDb.callLogs.unshift({
          id: `call-${Date.now()}`,
          accountId: account.id,
          agentName: actor,
          disposition: account.disposition,
          durationSec: call.talkSeconds ?? call.durationSec,
          notes: call.wrapUpNotes || '',
          calledAt: now,
        });
        mockDb.history.unshift({
          id: `his-${Date.now()}`,
          accountNumber: account.accountNumber,
          customerName: account.customerName,
          actor,
          actorRole: req.user?.role || 'Agent',
          type: 'Call',
          summary: `Call (${call.direction}, ${call.talkSeconds ?? call.durationSec}s) wrapped up as ${parsed.data.disposition}${call.wrapUpNotes ? `: ${call.wrapUpNotes}` : ''}`,
          timestamp: now,
        });
      }
    }

    const activityTypeMap: Record<string, 'PTP' | 'CBK' | 'BPTP' | 'LPTP' | 'PAYMENT'> = {
      PTP: 'PTP',
      CBK: 'CBK',
      BPTP: 'BPTP',
      LPTP: 'LPTP',
      PAID: 'PAYMENT',
    };
    const actType = activityTypeMap[parsed.data.disposition];
    if (actType) {
      const activity = {
        id: `act-${Date.now()}`,
        type: actType,
        message: `${actor} logged ${parsed.data.disposition} on ${call.direction} call to ${call.customerName || call.accountNumber || call.maskedTo}`,
        agentName: actor,
        accountNumber: call.accountNumber || 'LEAD',
        timestamp: now,
      };
      mockDb.liveActivity.unshift(activity);
      io.emit('activity:new', activity);
    }
    io.emit('call:updated', call);
    saveDatabase();

    res.json({ call });
  });

  // Call history & live calls (scoped by RBAC)
  router.get('/calls', authenticate, (req: AuthedRequest, res) => {
    const direction = sanitizeString(req.query.direction);
    const status = sanitizeString(req.query.status);
    const search = sanitizeString(req.query.search).toLowerCase();

    const items = telephonyStore.calls.filter((c) => {
      if (!canAccessCallRecord(req.user, c)) return false;
      if (direction && direction !== 'all' && c.direction !== direction) return false;
      if (status && status !== 'all' && c.status !== status) return false;
      if (
        search &&
        !`${c.accountNumber || ''} ${c.customerName || ''} ${c.agentName || ''} ${c.maskedTo} ${c.maskedFrom} ${c.disposition || ''}`
          .toLowerCase()
          .includes(search)
      ) {
        return false;
      }
      return true;
    });

    res.json({ calls: items });
  });

  // Secure recording playback (real validated VOBIZ/disk recording + HTTP 206 Range seeking)
  router.get('/recordings/:callUuid/stream', authenticate, async (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find(
      (c) =>
        c.id === req.params.callUuid ||
        c.callUuid === req.params.callUuid ||
        c.providerCallId === req.params.callUuid ||
        c.vobizCallUuid === req.params.callUuid ||
        c.sipCallId === req.params.callUuid,
    );
    await serveCallRecording(req, res, call, provider);
  });

  // Manual Sync from VOBIZ (CDRs + missing recordings)
  router.post('/sync', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), async (req: AuthedRequest, res) => {
    const startDate = req.body?.startDate ? sanitizeString(req.body.startDate) : undefined;
    const endDate = req.body?.endDate ? sanitizeString(req.body.endDate) : undefined;
    const result = await provider.syncCdrs({ startDate, endDate });
    telephonyStore.recordAudit(req.user?.name || 'Admin', 'SYNC_VOBIZ_CDRS', `synced=${result.synced}, imported=${result.imported || 0}`);
    res.json(result);
  });

  // Admin-only debug endpoint listing calls where recording_status != available + raw webhooks
  router.get('/debug/recordings', authenticate, requireRole('Super Admin', 'Admin'), (_req, res) => {
    const nonAvailable = telephonyStore.calls
      .filter((c) => c.recordingStatus !== 'available' && c.recordingStatus !== 'ready')
      .slice(0, 100)
      .map((c) => ({
        id: c.id,
        callUuid: c.callUuid,
        internalCallId: c.internalCallId,
        providerCallId: c.providerCallId || c.vobizCallUuid || null,
        status: c.status,
        durationSec: c.billableSeconds ?? c.talkSeconds ?? c.durationSec,
        recordingStatus: c.recordingStatus || 'not_recorded',
        recordingAttempts: c.recordingAttempts || 0,
        lastError: c.lastError || c.recordingValidationError || null,
        startedAt: c.startedAt,
        endedAt: c.endedAt || null,
      }));
    res.json({
      totalCalls: telephonyStore.calls.length,
      nonAvailableCount: nonAvailable.length,
      nonAvailableCalls: nonAvailable,
      rawWebhookEvents: telephonyStore.rawWebhookEvents.slice(0, 50),
    });
  });

  // Supervisor Live Board
  router.get('/supervisor/live', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    const activeCalls = telephonyStore.calls.filter((c) =>
      ['initiating', 'ringing', 'in-progress', 'on-hold'].includes(c.status),
    );
    res.json({
      activeCalls,
      queueLength: activeCalls.filter((c) => c.status === 'ringing').length,
      avgWaitSec: 14,
      endpoints: telephonyStore.endpoints,
    });
  });

  router.post(
    '/supervisor/:callUuid/control',
    authenticate,
    requireRole('Admin', 'Manager'),
    async (req: AuthedRequest, res) => {
      const schema = z.object({ mode: z.enum(['listen', 'whisper', 'barge', 'force-end']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid supervisor control mode' });
        return;
      }
      await provider.supervisorControl(String(req.params.callUuid), parsed.data.mode);
      telephonyStore.recordAudit(
        req.user?.name || 'Supervisor',
        `SUPERVISOR_${parsed.data.mode.toUpperCase()}`,
        String(req.params.callUuid),
      );
      res.json({ ok: true });
    },
  );

  // Endpoints CRUD
  router.get('/endpoints', authenticate, (_req, res) => {
    res.json({ endpoints: telephonyStore.endpoints, numbers: telephonyStore.numbers });
  });

  router.post('/endpoints', authenticate, requireRole('Super Admin'), async (req, res) => {
    const schema = z.object({
      username: z.string().min(3),
      password: z.string().min(6),
      agentId: z.string().min(2),
      agentName: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid endpoint details' });
      return;
    }
    const ep = await provider.createEndpoint(
      sanitizeString(parsed.data.username),
      parsed.data.password,
      parsed.data.agentId,
      sanitizeString(parsed.data.agentName),
    );
    res.status(201).json({ endpoint: ep });
  });

  router.delete('/endpoints/:id', authenticate, requireRole('Super Admin'), async (req, res) => {
    await provider.deleteEndpoint(String(req.params.id));
    res.json({ deleted: true });
  });

  // Compliance, DND & Settings
  router.get('/compliance', authenticate, (_req, res) => {
    res.json({
      compliance: telephonyStore.compliance,
      dndList: Array.from(telephonyStore.dndList),
      auditLogs: telephonyStore.auditLogs.slice(0, 40),
    });
  });

  router.patch('/compliance', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
    const body = req.body || {};
    if (typeof body.callingHoursStart === 'string') telephonyStore.compliance.callingHoursStart = body.callingHoursStart;
    if (typeof body.callingHoursEnd === 'string') telephonyStore.compliance.callingHoursEnd = body.callingHoursEnd;
    if (typeof body.enforceCallingHours === 'boolean') telephonyStore.compliance.enforceCallingHours = body.enforceCallingHours;
    if (typeof body.maxDailyAttemptsPerAccount === 'number') {
      telephonyStore.compliance.maxDailyAttemptsPerAccount = Math.max(1, Math.min(50, body.maxDailyAttemptsPerAccount));
    }
    if (typeof body.recordingEnabled === 'boolean') telephonyStore.compliance.recordingEnabled = body.recordingEnabled;
    if (typeof body.enforceDnd === 'boolean') telephonyStore.compliance.enforceDnd = body.enforceDnd;
    if (typeof body.enableCampaigns === 'boolean') telephonyStore.compliance.enableCampaigns = body.enableCampaigns;
    if (typeof body.outboundKillSwitch === 'boolean') telephonyStore.compliance.outboundKillSwitch = body.outboundKillSwitch;
    if (body.dialMode === 'live' || body.dialMode === 'test') {
      telephonyStore.compliance.dialMode = body.dialMode;
    }
    if (Array.isArray(body.testAllowList)) {
      telephonyStore.compliance.testAllowList = body.testAllowList
        .map((n: unknown) => normalizeToE164(String(n || '')))
        .filter((n: string | null): n is string => Boolean(n));
    }
    if (body.roleDialPolicy && typeof body.roleDialPolicy === 'object') {
      const updatedPolicy = { ...telephonyStore.compliance.roleDialPolicy };
      for (const [roleName, perms] of Object.entries(body.roleDialPolicy as Record<string, unknown>)) {
        if (roleName === 'Super Admin') {
          updatedPolicy['Super Admin'] = { canDial: true, freeDial: true };
          continue;
        }
        if (perms && typeof perms === 'object') {
          const p = perms as { canDial?: unknown; freeDial?: unknown };
          updatedPolicy[roleName] = {
            canDial: typeof p.canDial === 'boolean' ? p.canDial : true,
            freeDial: typeof p.freeDial === 'boolean' ? p.freeDial : false,
          };
        }
      }
      telephonyStore.compliance.roleDialPolicy = updatedPolicy;
    }
    if (typeof body.minWalletBalanceInr === 'number') telephonyStore.compliance.minWalletBalanceInr = Math.max(0, body.minWalletBalanceInr);
    if (typeof body.lowWalletWarningInr === 'number') telephonyStore.compliance.lowWalletWarningInr = Math.max(0, body.lowWalletWarningInr);
    if (typeof body.maxCps === 'number') telephonyStore.compliance.maxCps = Math.max(1, body.maxCps);
    if (typeof body.maxConcurrency === 'number') telephonyStore.compliance.maxConcurrency = Math.max(1, body.maxConcurrency);
    if (typeof body.dailyOrgCallCap === 'number') telephonyStore.compliance.dailyOrgCallCap = Math.max(1, body.dailyOrgCallCap);
    if (typeof body.perAgentDailyCallCap === 'number') telephonyStore.compliance.perAgentDailyCallCap = Math.max(1, body.perAgentDailyCallCap);
    if (typeof body.perAgentDailyMinuteCap === 'number') telephonyStore.compliance.perAgentDailyMinuteCap = Math.max(1, body.perAgentDailyMinuteCap);
    if (typeof body.rateLimitPerMinute === 'number') telephonyStore.compliance.rateLimitPerMinute = Math.max(1, body.rateLimitPerMinute);
    telephonyStore.recordAudit(
      req.user?.name || 'Admin',
      'UPDATE_COMPLIANCE',
      `dialMode=${telephonyStore.compliance.dialMode.toUpperCase()}`,
    );
    saveDatabase();
    res.json({ compliance: telephonyStore.compliance });
  });

  router.post('/dnd', authenticate, requireRole('Super Admin'), (req, res) => {
    const e164 = normalizeToE164(String(req.body.phone || ''));
    if (!e164) {
      res.status(400).json({ error: 'Invalid phone number' });
      return;
    }
    telephonyStore.dndList.add(e164);
    res.status(201).json({ dndList: Array.from(telephonyStore.dndList) });
  });

  router.delete('/dnd/:phone', authenticate, requireRole('Super Admin'), (req, res) => {
    const decoded = decodeURIComponent(String(req.params.phone));
    telephonyStore.dndList.delete(decoded);
    res.json({ dndList: Array.from(telephonyStore.dndList) });
  });

  // Health, Connection Test, Webhook Test, CDR Sync
  router.get('/health', authenticate, (_req, res) => {
    const errorRate =
      telephonyStore.apiRequestsCount > 0
        ? Number(((telephonyStore.apiErrorsCount / telephonyStore.apiRequestsCount) * 100).toFixed(1))
        : 0;
    res.json({
      providerMode: provider.mode,
      registeredAgents: telephonyStore.endpoints.filter((e) => e.registered).length,
      totalEndpoints: telephonyStore.endpoints.length,
      lastWebhook: telephonyStore.webhookLogs[0] || null,
      recentWebhooks: telephonyStore.webhookLogs.slice(0, 10),
      apiErrorRatePct: errorRate,
    });
  });

  router.post('/test-connection', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const result = await provider.testConnection();
    res.json(result);
  });

  router.post('/test-webhook', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    const entry = {
      id: `wh-test-${Date.now()}`,
      event: 'test-ping',
      callUuid: `test-${Date.now()}`,
      verified: true,
      receivedAt: new Date().toISOString(),
    };
    telephonyStore.webhookLogs.unshift(entry);
    res.json({ ok: true, webhook: entry });
  });

  router.post('/cdr/sync', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const result = await provider.syncCdrs();
    res.json(result);
  });

  // Call Doctor Diagnostics (End-to-End Telephony Readiness & Last 10 Calls Audit)
  router.get('/call-doctor', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), async (_req, res) => {
    const checks: Array<{ id: string; label: string; status: 'pass' | 'warn' | 'fail'; detail: string; fixHint?: string }> = [];

    const hasCreds = Boolean(process.env.VOBIZ_AUTH_ID && process.env.VOBIZ_AUTH_TOKEN);
    const conn = await provider.testConnection();
    checks.push({
      id: 'vobiz_api',
      label: 'VOBIZ REST API & Credentials',
      status: hasCreds && conn.ok ? 'pass' : 'fail',
      detail: hasCreds ? `${conn.message} (${conn.latencyMs}ms)` : 'VOBIZ_AUTH_ID / VOBIZ_AUTH_TOKEN missing',
      fixHint: hasCreds && conn.ok ? undefined : 'Set valid VOBIZ_AUTH_ID and VOBIZ_AUTH_TOKEN in server environment.',
    });

    const balance = await provider.getAccountBalance('INR').catch(() => null);
    checks.push({
      id: 'wallet_balance',
      label: 'VOBIZ Prepaid Balance',
      status: balance && balance.availableBalance >= telephonyStore.compliance.minWalletBalanceInr ? 'pass' : 'warn',
      detail: balance ? `₹${balance.availableBalance.toFixed(2)} ${balance.currency} (min ₹${telephonyStore.compliance.minWalletBalanceInr})` : 'Unable to fetch balance',
      fixHint: balance && balance.availableBalance < telephonyStore.compliance.minWalletBalanceInr ? 'Top up your VOBIZ wallet in console.vobiz.ai.' : undefined,
    });

    const publicBase = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
    let webhookReachable = false;
    let webhookProbeDetail = 'PUBLIC_BASE_URL not configured';
    if (publicBase) {
      try {
        const probe = await fetch(`${publicBase}/healthz`, { signal: AbortSignal.timeout(4000) });
        webhookReachable = probe.ok;
        webhookProbeDetail = `${publicBase} responded HTTP ${probe.status}`;
      } catch (err) {
        webhookProbeDetail = `${publicBase} probe failed: ${err instanceof Error ? err.message : 'unreachable'}`;
      }
    }
    checks.push({
      id: 'webhook_public_url',
      label: 'Public HTTPS Webhook Base URL',
      status: publicBase.startsWith('https://') && webhookReachable ? 'pass' : 'fail',
      detail: webhookProbeDetail,
      fixHint: !publicBase.startsWith('https://') || !webhookReachable ? 'Set PUBLIC_BASE_URL to your deployed HTTPS Render URL and ensure /healthz returns 200.' : undefined,
    });

    const [remoteApps, remoteEps, purchasedNums] = await Promise.all([
      provider.listRemoteApplications?.().catch(() => []) ?? Promise.resolve([]),
      provider.listRemoteEndpoints?.().catch(() => []) ?? Promise.resolve([]),
      provider.getPurchasedNumbers().catch(() => []),
    ]);

    const solvanceApp = remoteApps.find((a) => a.appName === 'Solvance-Voice-App') || remoteApps.find((a) => a.appId === telephonyStore.applicationId);
    const appPointsToUs = Boolean(solvanceApp && publicBase && solvanceApp.answerUrl.startsWith(publicBase));
    checks.push({
      id: 'vobiz_app',
      label: 'VOBIZ Voice Application Attachment',
      status: appPointsToUs ? 'pass' : solvanceApp ? 'warn' : 'fail',
      detail: solvanceApp
        ? `App "${solvanceApp.appName}" (${solvanceApp.appId}) answer_url=${solvanceApp.answerUrl}`
        : 'No Solvance-Voice-App found on VOBIZ account',
      fixHint: !appPointsToUs ? 'Click "Auto-Configure Vobiz App" in Telephony Settings to link VOBIZ webhooks to this server.' : undefined,
    });

    const localEps = telephonyStore.endpoints.filter((e) => e.endpointId !== 'vobiz-ep-01');
    const attachedEps = remoteEps.filter(
      (e) =>
        e.applicationId &&
        solvanceApp?.appId &&
        (e.applicationId === solvanceApp.appId || e.applicationId.includes(solvanceApp.appId)),
    );
    checks.push({
      id: 'sip_wss_endpoint',
      label: 'WebRTC SIP WSS Endpoint & Registration',
      status: localEps.length > 0 && attachedEps.length > 0 ? (localEps.some((e) => e.registered) ? 'pass' : 'warn') : 'fail',
      detail: `Local credentials: ${localEps.length}, Registered in browser: ${localEps.filter((e) => e.registered).length}, Remote endpoints linked to app: ${attachedEps.length}/${remoteEps.length}`,
      fixHint: localEps.length === 0 ? 'Create a real alphanumeric VOBIZ SIP endpoint in Telephony Settings.' : attachedEps.length === 0 ? 'Run Setup App so endpoints route through Solvance-Voice-App.' : undefined,
    });

    const turnUrl = (process.env.TURN_URL || '').trim();
    const turnUser = (process.env.TURN_USER || process.env.TURN_USERNAME || '').trim();
    const turnConfigured = Boolean(turnUrl && turnUser);
    checks.push({
      id: 'ice_stun_turn',
      label: 'STUN / TURN NAT Traversal',
      status: turnConfigured ? 'pass' : 'warn',
      detail: turnConfigured
        ? `STUN (${process.env.STUN_URL || 'stun.l.google.com:19302'}) + TURN (${turnUrl}) configured`
        : `STUN configured (${process.env.STUN_URL || 'stun.l.google.com:19302'}); TURN server optional for strict NAT`,
      fixHint: !turnConfigured ? 'Configure TURN_URL, TURN_USER, TURN_PASS if users behind corporate NAT get one-way audio.' : undefined,
    });

    checks.push({
      id: 'dids',
      label: 'Purchased VOBIZ DIDs',
      status: purchasedNums.length > 0 ? 'pass' : 'fail',
      detail: `${purchasedNums.length} DID(s) available: ${purchasedNums.map((n) => n.number).join(', ') || 'none'}`,
      fixHint: purchasedNums.length === 0 ? 'Purchase or sync a Voice DID in console.vobiz.ai.' : undefined,
    });

    const sigConfigured = Boolean((process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET) && process.env.VOBIZ_AUTH_TOKEN);
    checks.push({
      id: 'webhook_security',
      label: 'Webhook Secret & VOBIZ HMAC Verification',
      status: sigConfigured ? 'pass' : 'warn',
      detail: sigConfigured
        ? 'Unguessable secret path token & HMAC-SHA256 verification active'
        : 'WEBHOOK_SECRET not configured (configure WEBHOOK_SECRET + VOBIZ_AUTH_TOKEN)',
    });

    const storageProbe = testRecordingStorageWritable();
    checks.push({
      id: 'recording_storage',
      label: 'Recording Storage Write Test',
      status: storageProbe.ok ? (storageProbe.provider === 'cloudinary' ? 'pass' : 'warn') : 'fail',
      detail: storageProbe.detail,
    });

    const disabledRecCall = telephonyStore.calls.find((c) =>
      c.recordingValidationError?.toLowerCase().includes('not enabled'),
    );
    checks.push({
      id: 'recording_enabled',
      label: 'Account Call Recording Status',
      status: disabledRecCall ? 'fail' : telephonyStore.compliance.recordingEnabled ? 'pass' : 'warn',
      detail: disabledRecCall
        ? disabledRecCall.recordingValidationError!
        : telephonyStore.compliance.recordingEnabled
          ? 'Dual-leg Vobiz <Record recordSession="true"> + stereo Record API enabled'
          : 'Call Recording Disabled in Compliance Settings',
    });

    const isLiveMode = telephonyStore.compliance.dialMode === 'live';
    checks.push({
      id: 'dial_policy',
      label: 'Dial Mode & Guard Policy',
      status: isLiveMode ? 'pass' : 'warn',
      detail: isLiveMode
        ? 'Dial Mode: LIVE (Dial Guard removed; any valid number allowed by role policy)'
        : `Dial Mode: TEST (restricted to ${telephonyStore.compliance.testAllowList.length} allow-listed numbers)`,
      fixHint: isLiveMode ? undefined : 'Switch Dial Mode back to LIVE in Telephony Settings for production calling.',
    });

    const secretSlug = (process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET || '').trim();
    const whPrefix = `${publicBase || ''}/webhooks/vobiz${secretSlug ? `/${secretSlug}` : ''}`;

    res.json({
      providerMode: provider.mode,
      dialMode: telephonyStore.compliance.dialMode,
      dialGuardRemoved: true,
      wssUrl: process.env.VOBIZ_WSS_URL || 'wss://registrar.vobiz.ai:5063',
      publicBaseUrl: publicBase,
      applicationId: solvanceApp?.appId || telephonyStore.applicationId,
      turnConfigured,
      webhookUrls: {
        answer: `${whPrefix}/answer`,
        ring: `${whPrefix}/ring`,
        hangup: `${whPrefix}/hangup`,
        recording: `${whPrefix}/recording`,
      },
      checks,
      last10Calls: telephonyStore.calls.slice(0, 10).map((c) => ({
        callUuid: c.callUuid,
        direction: c.direction,
        from: c.from,
        maskedTo: c.maskedTo,
        customerName: c.customerName,
        status: c.status,
        hangupCause: c.hangupCause,
        hangupSource: c.hangupSource,
        talkSeconds: c.talkSeconds ?? c.durationSec,
        costInr: c.costInr,
        recordingStatus: c.recordingStatus || (c.recordingReady ? 'ready' : 'none'),
        recordingValidationError: c.recordingValidationError,
        source: c.source || 'api',
        startedAt: c.startedAt,
      })),
    });
  });

  // Call Doctor: Dry-run number dialability test (validates format, safety, role permission, DND, DID & balance without calling)
  router.post('/dial-policy/test-number', authenticate, async (req: AuthedRequest, res) => {
    const schema = z.object({
      phone: z.string().min(1),
      from: z.string().optional(),
      accountId: z.string().optional(),
      dncOverrideReason: z.string().optional(),
      simulateRole: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a phone number to test.' });
      return;
    }

    if (provider.mode === 'vobiz') {
      await provider.getAccountBalance('INR').catch(() => undefined);
    }

    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const effectiveRole =
      user?.role === 'Super Admin' && parsed.data.simulateRole
        ? parsed.data.simulateRole
        : user?.role || req.user?.role;
    const defaultDid =
      telephonyStore.numbers.find((n) => n.isDefault && n.active)?.number ||
      telephonyStore.numbers.find((n) => n.active)?.number ||
      process.env.VOBIZ_CALLER_ID;
    const testFrom = parsed.data.from || defaultDid;
    const anyRegistered = telephonyStore.endpoints.some((e) => e.registered);

    const result = runPreCallChecks({
      phone: parsed.data.phone,
      from: testFrom,
      accountId: parsed.data.accountId,
      agentId: user?.id,
      agentName: user?.name,
      userRole: effectiveRole,
      agentStatus: user?.status || 'Available',
      sipRegistered: anyRegistered,
      micGranted: true,
      dncOverrideReason: parsed.data.dncOverrideReason,
      dryRun: true,
    });

    res.json({
      allowed: result.allowed,
      code: result.code,
      canOverride: result.canOverride,
      reason: result.reason || (result.allowed ? 'Number passed all pre-call & policy checks.' : 'Blocked'),
      normalizedNumber: result.e164 || null,
      testedCallerId: testFrom || null,
      testedRole: effectiveRole || 'Super Admin',
      dialMode: telephonyStore.compliance.dialMode,
      dialGuardRemoved: true,
      checks: result.checks,
    });
  });

  // Telephony Reports (scoped by RBAC)
  router.get('/reports', authenticate, (req: AuthedRequest, res) => {
    const calls = telephonyStore.calls.filter((c) => canAccessCallRecord(req.user, c));
    const totalCalls = calls.length;
    const missed = calls.filter((c) => c.status === 'missed' || c.status === 'no_answer').length;
    const getDuration = (c: TelephonyCallRecord) => c.billableSeconds ?? c.talkSeconds ?? c.durationSec ?? 0;
    const connected = calls.filter((c) => getDuration(c) > 0 || c.status === 'completed').length;
    const totalTalkSec = calls.reduce((s, c) => s + getDuration(c), 0);
    const totalCost = calls.reduce((s, c) => s + (c.costInr || 0), 0);

    const byAgentMap = new Map<string, { agent: string; calls: number; connected: number; talkSec: number }>();
    calls.forEach((c) => {
      const name = c.agentName || 'Unassigned';
      const cur = byAgentMap.get(name) || { agent: name, calls: 0, connected: 0, talkSec: 0 };
      const dur = getDuration(c);
      cur.calls += 1;
      if (dur > 0 || c.status === 'completed') cur.connected += 1;
      cur.talkSec += dur;
      byAgentMap.set(name, cur);
    });

    res.json({
      summary: {
        totalCalls,
        connectRatePct: totalCalls > 0 ? Number(((connected / totalCalls) * 100).toFixed(1)) : 0,
        missedRatePct: totalCalls > 0 ? Number(((missed / totalCalls) * 100).toFixed(1)) : 0,
        avgHandleTimeSec: connected > 0 ? Math.round(totalTalkSec / connected) : 0,
        totalTalkSec,
        totalTalkMin: Number((totalTalkSec / 60).toFixed(1)),
        avgCostInr: totalCalls > 0 ? Number((totalCost / totalCalls).toFixed(2)) : 0,
      },
      byAgent: Array.from(byAgentMap.values()),
    });
  });

  // Bulk Campaigns (Phase 2, feature flagged)
  router.get('/campaigns', authenticate, (_req, res) => {
    res.json({
      enabled: telephonyStore.compliance.enableCampaigns,
      campaigns: telephonyStore.campaigns,
    });
  });

  router.post('/campaigns', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const schema = z.object({
      name: z.string().min(3),
      callerId: z.string().min(6),
      pacingCallsPerMin: z.number().min(1).max(60).default(10),
      leads: z.array(z.string()).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign payload' });
      return;
    }

    let dndSkipped = 0;
    let validLeads = 0;
    for (const raw of parsed.data.leads) {
      const e164 = normalizeToE164(raw);
      if (!e164 || telephonyStore.dndList.has(e164)) {
        dndSkipped += 1;
      } else {
        validLeads += 1;
      }
    }

    const camp = {
      id: `camp-${Date.now()}`,
      name: sanitizeString(parsed.data.name),
      callerId: parsed.data.callerId,
      status: 'Draft' as const,
      pacingCallsPerMin: parsed.data.pacingCallsPerMin,
      totalLeads: validLeads,
      dialed: 0,
      connected: 0,
      dndSkipped,
      createdAt: new Date().toISOString(),
    };
    telephonyStore.campaigns.unshift(camp);
    res.status(201).json({ campaign: camp });
  });

  router.post('/campaigns/:id/toggle', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const camp = telephonyStore.campaigns.find((c) => c.id === req.params.id);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    camp.status = camp.status === 'Running' ? 'Paused' : 'Running';
    if (camp.status === 'Running' && camp.dialed < camp.totalLeads) {
      camp.dialed = Math.min(camp.totalLeads, camp.dialed + 5);
      camp.connected = Math.min(camp.dialed, camp.connected + 3);
    }
    res.json({ campaign: camp });
  });

  return router;
}

export function createDidRouter(provider: TelephonyProvider): Router {
  const didRouter = Router();

  didRouter.get('/', authenticate, async (req: AuthedRequest, res) => {
    if (telephonyStore.numbers.length === 0 && provider.syncDids) {
      await provider.syncDids().catch(() => []);
    }
    const isAdminOrSuper = ['Super Admin', 'Admin', 'Agency Admin', 'Manager'].includes(req.user?.role || '');
    const list = isAdminOrSuper
      ? telephonyStore.numbers
      : telephonyStore.numbers.filter((n) => n.active && n.isActiveInApp !== false);
    const sorted = [...list].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    res.json({ dids: sorted });
  });

  didRouter.post('/sync', authenticate, requireRole('Super Admin', 'Admin'), async (_req, res) => {
    const dids = provider.syncDids ? await provider.syncDids() : telephonyStore.numbers;
    res.json({ dids });
  });

  didRouter.patch('/:e164', authenticate, requireRole('Super Admin', 'Admin'), (req, res) => {
    const e164 = normalizeToE164(decodeURIComponent(String(req.params.e164)));
    const found = telephonyStore.numbers.find((n) => n.number === e164 || n.e164 === e164);
    if (!found) {
      res.status(404).json({ error: 'DID not found' });
      return;
    }
    if (typeof req.body.isActiveInApp === 'boolean') found.isActiveInApp = req.body.isActiveInApp;
    if (req.body.isDefault === true) {
      telephonyStore.numbers.forEach((n) => {
        n.isDefault = n.number === found.number;
      });
    }
    saveDatabase();
    res.json({ did: found });
  });

  didRouter.post('/:e164/attach', authenticate, requireRole('Super Admin', 'Admin'), async (req, res) => {
    const e164 = decodeURIComponent(String(req.params.e164));
    const attached = provider.attachDidToApp ? await provider.attachDidToApp(e164) : null;
    if (!attached) {
      res.status(404).json({ error: 'DID not found or invalid E.164' });
      return;
    }
    res.json({ did: attached });
  });

  return didRouter;
}

export function createCallLogsRouter(provider: TelephonyProvider, io: SocketIOServer): Router {
  const callLogsRouter = Router();

  callLogsRouter.get('/:id/recording', authenticate, async (req: AuthedRequest, res) => {
    const idParam = String(req.params.id);
    const call = telephonyStore.calls.find(
      (c) =>
        c.id === idParam ||
        c.callUuid === idParam ||
        c.internalCallId === idParam ||
        c.providerCallId === idParam ||
        c.vobizCallUuid === idParam,
    );
    await serveCallRecording(req, res, call, provider);
  });

  callLogsRouter.post('/:id/recording/retry', authenticate, async (req: AuthedRequest, res) => {
    const idParam = String(req.params.id);
    const call = telephonyStore.calls.find(
      (c) =>
        c.id === idParam ||
        c.callUuid === idParam ||
        c.internalCallId === idParam ||
        c.providerCallId === idParam ||
        c.vobizCallUuid === idParam,
    );
    if (!call) {
      res.status(404).json({ error: 'Call log not found' });
      return;
    }
    if (!canAccessCallRecord(req.user, call)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    call.recordingStatus = 'processing';
    call.recordingAttempts = (call.recordingAttempts || 0) + 1;
    await provider.syncCdrs().catch(() => undefined);
    const audio = provider.fetchRecordingAudio ? await provider.fetchRecordingAudio(call).catch(() => null) : null;
    const latestRecStatus = String(call.recordingStatus || '');
    if (!audio && latestRecStatus !== 'available' && latestRecStatus !== 'ready') {
      call.recordingStatus = 'failed';
      call.lastError = call.lastError || 'Recording not found on VOBIZ during manual retry.';
    } else if (audio) {
      io.emit('call:recording_ready', { callUuid: call.callUuid, recordingUrl: call.recordingUrl });
    }
    io.emit('call:updated', call);
    saveDatabase();
    res.json({ call });
  });

  callLogsRouter.post('/sync', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), async (req: AuthedRequest, res) => {
    const startDate = req.body?.startDate ? sanitizeString(req.body.startDate) : undefined;
    const endDate = req.body?.endDate ? sanitizeString(req.body.endDate) : undefined;
    const result = await provider.syncCdrs({ startDate, endDate });
    telephonyStore.recordAudit(req.user?.name || 'Admin', 'SYNC_VOBIZ_CDRS', `synced=${result.synced}, imported=${result.imported || 0}`);
    res.json(result);
  });

  return callLogsRouter;
}
