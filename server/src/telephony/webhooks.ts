import crypto from 'crypto';
import express, { NextFunction, Request, Response, Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import { TelephonyProvider } from './provider.ts';
import { buildInboundAnswerXml, escapeXml } from './routing.ts';
import { telephonyStore } from './store.ts';
import { CallLifecycleStatus, TelephonyCallRecord } from './types.ts';

function extractSipHeader(req: Request, key: string): string {
  const target = key.toLowerCase();
  const sources: Array<Record<string, unknown>> = [
    (req.body || {}) as Record<string, unknown>,
    (req.query || {}) as Record<string, unknown>,
  ];
  for (const src of sources) {
    for (const [k, v] of Object.entries(src)) {
      const norm = k.toLowerCase().replace(/^variable_/, '').replace(/^sip_h_/, '');
      if (norm === target && v) {
        return String(v).trim();
      }
    }
  }
  const hdr = req.header(key) || req.header(`SIP-${key}`);
  return hdr ? hdr.trim() : '';
}

function mapTerminalStatus(params: {
  direction: 'outbound' | 'inbound';
  statusRaw: string;
  cause: string;
  answeredAt?: string;
  talkSeconds: number;
}): CallLifecycleStatus {
  const st = params.statusRaw.toLowerCase();
  const cause = params.cause.toUpperCase();

  if (st === 'busy' || cause.includes('BUSY')) return 'busy';
  if (st === 'rejected' || cause.includes('REJECTED')) return 'rejected';
  if (st === 'no-answer' || st === 'no_answer' || cause.includes('NO_ANSWER') || cause.includes('NO_USER_RESPONSE') || cause.includes('ORIGINATOR_CANCEL')) {
    return params.direction === 'inbound' ? 'missed' : 'no_answer';
  }
  if (st === 'failed' || cause.includes('UNALLOCATED') || cause.includes('FAILURE') || cause.includes('CONGESTION')) {
    return 'failed';
  }
  if (params.talkSeconds > 0 || Boolean(params.answeredAt)) {
    return 'completed';
  }
  return params.direction === 'inbound' ? 'missed' : 'no_answer';
}

export function verifyVobizSignature(req: Request): boolean {
  const authToken = process.env.VOBIZ_AUTH_TOKEN;
  const sigV3 = req.header('X-Vobiz-Signature-V3');
  const sigV2 = req.header('X-Vobiz-Signature-V2');
  const nonce = req.header('X-Vobiz-Signature-V3-Nonce') || req.header('X-Vobiz-Signature-V2-Nonce') || '';

  if (nonce) {
    if (telephonyStore.usedNonces.has(nonce)) {
      return false;
    }
    telephonyStore.usedNonces.add(nonce);
    if (telephonyStore.usedNonces.size > 5000) {
      const first = telephonyStore.usedNonces.values().next().value;
      if (first) telephonyStore.usedNonces.delete(first);
    }
  }

  const allowList = process.env.VOBIZ_IP_ALLOWLIST;
  if (allowList) {
    const allowed = allowList.split(',').map((s) => s.trim()).filter(Boolean);
    const reqIp = req.ip || '';
    if (allowed.length > 0 && !allowed.some((ip) => reqIp.includes(ip))) {
      return false;
    }
  }

  const expectedSecret = (process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET || '').trim();
  if (expectedSecret && req.params.secret) {
    return req.params.secret === expectedSecret;
  }

  const signature = sigV3 || sigV2;
  if (!signature) {
    return process.env.NODE_ENV === 'test' || !expectedSecret;
  }
  if (!authToken) return false;

  const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
  const payload = `${fullUrl}${nonce}`;
  const expected = crypto.createHmac('sha256', authToken).update(payload).digest('base64');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function createVobizWebhookRouter(io: SocketIOServer, provider?: TelephonyProvider): Router {
  const router = Router();
  router.use(express.urlencoded({ extended: false }));
  router.use(express.json());

  const guard = (req: Request, res: Response, next: NextFunction) => {
    if (!verifyVobizSignature(req)) {
      res.status(403).json({ error: 'Invalid webhook signature or secret' });
      return;
    }
    next();
  };

  const handleAnswer = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || req.body.UUID || `vbz-${Date.now()}`);
    const fromRaw = String(req.body.From || req.body.Caller || '');
    const toRaw = String(req.body.To || req.body.Callee || req.body.Destination || telephonyStore.numbers[0]?.number || '');

    const sipCallerIdHdr = extractSipHeader(req, 'x-vh-callerid') || extractSipHeader(req, 'x-ph-callerid');
    const sipAccountHdr = extractSipHeader(req, 'x-vh-accountid');
    const sipCallRefHdr = extractSipHeader(req, 'x-vh-callref');

    const isFromSipEndpoint = fromRaw.toLowerCase().startsWith('sip:') || Boolean(sipCallerIdHdr);
    const directionRaw = String(req.query.dir || req.body.Direction || '').toLowerCase();
    const direction: 'outbound' | 'inbound' =
      isFromSipEndpoint || directionRaw.startsWith('outbound') ? 'outbound' : 'inbound';

    const publicBase = (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const secretVal = (process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET || '').trim();
    const secret = secretVal ? `/${secretVal}` : '';
    const recordingCallbackUrl = `${publicBase}/webhooks/vobiz${secret}/recording`;
    const statusCallbackUrl = `${publicBase}/webhooks/vobiz${secret}/status`;

    const routed = buildInboundAnswerXml({ from: fromRaw, to: toRaw, callUuid });
    let responseXml = routed.xml;
    let resolvedCallerId = normalizeToE164(fromRaw) || fromRaw;

    if (direction === 'outbound') {
      const normalizedTo = normalizeToE164(toRaw) || toRaw;
      const activeOutbound = telephonyStore.calls.find(
        (c) =>
          c.direction === 'outbound' &&
          (c.callUuid === callUuid ||
            c.vobizCallUuid === callUuid ||
            (sipCallRefHdr && (c.callUuid === sipCallRefHdr || c.sipCallId === sipCallRefHdr)) ||
            normalizeToE164(c.to) === normalizedTo),
      );

      resolvedCallerId =
        normalizeToE164(sipCallerIdHdr) ||
        normalizeToE164(String(req.query.callerId || '')) ||
        normalizeToE164(activeOutbound?.from || activeOutbound?.callerId || '') ||
        (!isFromSipEndpoint ? normalizeToE164(fromRaw) : null) ||
        normalizeToE164(telephonyStore.numbers[0]?.number || '') ||
        normalizeToE164(process.env.VOBIZ_CALLER_ID || '') ||
        '';

      if (!normalizedTo) {
        responseXml = '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Hangup reason="rejected" />\n</Response>';
      } else if (isFromSipEndpoint || req.query.source === 'webrtc') {
        // Option A: Browser WebRTC A-leg is connected -> Record dual legs (recordSession="true") & Dial B-leg customer directly with chosen DID
        const recordXml = telephonyStore.compliance.recordingEnabled
          ? `  <Record action="${escapeXml(recordingCallbackUrl)}" method="POST" recordSession="true" redirect="false" maxLength="3600" fileFormat="mp3" callbackUrl="${escapeXml(recordingCallbackUrl)}" callbackMethod="POST" />\n`
          : '';
        responseXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n${recordXml}  <Dial callerId="${escapeXml(resolvedCallerId)}" timeout="30" action="${escapeXml(statusCallbackUrl)}" method="POST" callbackUrl="${escapeXml(statusCallbackUrl)}" callbackMethod="POST">\n    <Number>${escapeXml(normalizedTo)}</Number>\n  </Dial>\n</Response>`;
      } else {
        // REST-initiated outbound call bridging into agent browser SIP endpoint
        const realSipEp = telephonyStore.endpoints.find(
          (ep) => ep.registered && ep.agentId === activeOutbound?.agentId,
        ) || telephonyStore.endpoints.find((ep) => ep.agentId === activeOutbound?.agentId);

        if (realSipEp) {
          const recordXml = telephonyStore.compliance.recordingEnabled
            ? `  <Record action="${escapeXml(recordingCallbackUrl)}" method="POST" recordSession="true" redirect="false" maxLength="3600" fileFormat="mp3" callbackUrl="${escapeXml(recordingCallbackUrl)}" callbackMethod="POST" />\n`
            : '';
          responseXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n${recordXml}  <Dial timeout="30" callerId="${escapeXml(resolvedCallerId)}" action="${escapeXml(statusCallbackUrl)}" method="POST">\n    <User>${escapeXml(realSipEp.sipUri)}</User>\n  </Dial>\n</Response>`;
        } else {
          responseXml = '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Speak>Agent softphone is not registered. Please log in to Solvance Softphone.</Speak>\n  <Hangup />\n</Response>';
        }
      }
    }

    // Respond fast (<2s) with VobizXML
    res.type('application/xml').status(200).send(responseXml);

    // Async DB + Socket.IO dispatch
    setImmediate(() => {
      const eventKey = `answer:${callUuid}`;
      if (telephonyStore.processedEvents.has(eventKey)) return;
      telephonyStore.processedEvents.add(eventKey);

      telephonyStore.webhookLogs.unshift({
        id: `wh-${Date.now()}`,
        event: 'answer',
        callUuid,
        verified: true,
        receivedAt: new Date().toISOString(),
      });

      const normalizedFrom = normalizeToE164(fromRaw) || fromRaw;
      const normalizedTo = normalizeToE164(toRaw) || toRaw;
      const account =
        (sipAccountHdr ? mockDb.accounts.find((a) => a.id === sipAccountHdr || a.accountNumber === sipAccountHdr) : undefined) ||
        mockDb.accounts.find(
          (a) =>
            normalizeToE164(a.phone) === (direction === 'outbound' ? normalizedTo : normalizedFrom) ||
            a.id === routed.accountId,
        );
      const agent = mockDb.users.find((u) => u.id === routed.agentId) || mockDb.users[0];

      let record: TelephonyCallRecord | undefined =
        telephonyStore.calls.find(
          (c) =>
            c.callUuid === callUuid ||
            c.vobizCallUuid === callUuid ||
            (sipCallRefHdr && (c.callUuid === sipCallRefHdr || c.sipCallId === sipCallRefHdr)),
        ) ||
        (direction === 'outbound'
          ? telephonyStore.calls.find(
              (c) =>
                c.direction === 'outbound' &&
                ['initiating', 'dialing', 'ringing'].includes(c.status) &&
                normalizeToE164(c.to) === normalizedTo,
            )
          : undefined);

      if (record) {
        record.vobizCallUuid = callUuid;
        if (direction === 'outbound' && resolvedCallerId) {
          record.from = resolvedCallerId;
          record.callerId = resolvedCallerId;
          record.maskedFrom = resolvedCallerId;
        }
        // Only mark ringing while B-leg dials; wait for DialAnswer/in-progress webhook or WebRTC connect before setting answeredAt
        if (!['in-progress', 'connected', 'answered', 'completed'].includes(record.status)) {
          record.status = 'ringing';
        }
        io.emit('call:updated', record);
        saveDatabase();
      } else if (direction === 'outbound') {
        record = {
          id: `tcall-${Date.now()}`,
          callUuid: sipCallRefHdr || callUuid,
          vobizCallUuid: callUuid,
          sipCallId: sipCallRefHdr || undefined,
          source: isFromSipEndpoint ? 'webrtc' : 'api',
          direction: 'outbound',
          from: resolvedCallerId,
          to: normalizedTo,
          callerId: resolvedCallerId,
          recipientNumber: normalizedTo,
          maskedFrom: resolvedCallerId,
          maskedTo: maskPhoneNumber(normalizedTo),
          accountId: account?.id,
          accountNumber: account?.accountNumber,
          customerName: account?.customerName || 'Dialed Customer',
          overdueAmount: account?.overdueAmount,
          agentId: agent?.id,
          agentName: agent?.name,
          status: 'ringing',
          startedAt: new Date().toISOString(),
          durationSec: 0,
          durationSeconds: 0,
          talkSeconds: 0,
          billsec: 0,
          costInr: 0,
          recordingReady: false,
          recordingStatus: 'none',
        };
        telephonyStore.calls.unshift(record);
        io.emit('call:updated', record);
        saveDatabase();
      } else {
        record = {
          id: `tcall-${Date.now()}`,
          callUuid,
          vobizCallUuid: callUuid,
          source: 'inbound',
          direction: 'inbound',
          from: fromRaw,
          to: toRaw,
          maskedFrom: maskPhoneNumber(fromRaw),
          maskedTo: toRaw,
          accountId: account?.id,
          accountNumber: account?.accountNumber,
          customerName: account?.customerName || 'Unknown Caller',
          overdueAmount: account?.overdueAmount,
          agentId: agent?.id,
          agentName: agent?.name,
          status: 'ringing',
          startedAt: new Date().toISOString(),
          durationSec: 0,
          durationSeconds: 0,
          talkSeconds: 0,
          billsec: 0,
          costInr: 0,
          recordingReady: false,
          recordingStatus: 'none',
        };
        telephonyStore.calls.unshift(record);
        io.emit('call:incoming', record);
        saveDatabase();
      }

      if (direction === 'inbound' && telephonyStore.compliance.recordingEnabled && callUuid) {
        void provider?.startCallRecording?.(callUuid);
      }
    });
  };

  const handleHangup = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || req.body.UUID || '');
    const billsecRaw = Number(req.body.BillDuration ?? req.body.Billsec ?? req.body.Duration ?? 0);
    const cause = String(req.body.HangupCause || 'NORMAL_CLEARING');
    const callStatusRaw = String(req.body.CallStatus || req.body.DialStatus || '').toLowerCase();

    res.status(200).json({ ok: true });

    setImmediate(() => {
      if (!callUuid) return;
      const eventKey = `hangup:${callUuid}`;
      if (telephonyStore.processedEvents.has(eventKey)) return;
      telephonyStore.processedEvents.add(eventKey);

      telephonyStore.webhookLogs.unshift({
        id: `wh-${Date.now()}`,
        event: 'hangup',
        callUuid,
        verified: true,
        receivedAt: new Date().toISOString(),
      });

      const call = telephonyStore.calls.find(
        (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid || c.sipCallId === callUuid,
      );
      if (!call) return;

      const endedAtIso = new Date().toISOString();
      const answerMs = call.answeredAt ? Date.parse(call.answeredAt) : 0;
      const fallbackTalk = answerMs ? Math.max(0, Math.round((Date.now() - answerMs) / 1000)) : 0;
      const talkSeconds = billsecRaw > 0 ? Math.round(billsecRaw) : fallbackTalk;

      const finalStatus = mapTerminalStatus({
        direction: call.direction,
        statusRaw: callStatusRaw,
        cause,
        answeredAt: call.answeredAt,
        talkSeconds,
      });

      const billedCostRaw = Number(
        req.body.TotalCost ?? req.body.TotalAmount ?? req.body.Amount ?? req.body.Cost,
      );
      call.status = finalStatus;
      call.endedAt = endedAtIso;
      call.hangupCause = cause;
      if (req.body.HangupCauseCode !== undefined) call.hangupCauseCode = String(req.body.HangupCauseCode);
      if (req.body.HangupSource) call.hangupSource = String(req.body.HangupSource);
      if (req.body.ParentCallUUID) call.parentCallUuid = String(req.body.ParentCallUUID);
      call.callerIdE164 = call.callerIdE164 || call.callerId || call.from;
      call.talkSeconds = finalStatus === 'completed' ? talkSeconds : 0;
      call.durationSec = call.talkSeconds;
      call.durationSeconds = call.talkSeconds;
      call.billsec = call.talkSeconds;

      // Reconcile CDR cost/billsec & real wallet balance asynchronously ~3s after hangup
      setTimeout(() => {
        void provider?.syncCdrs?.().catch(() => undefined);
        void provider?.getAccountBalance?.('INR').catch(() => undefined);
      }, 3000);

      if (Number.isFinite(billedCostRaw) && billedCostRaw >= 0) {
        call.costInr = Number(billedCostRaw.toFixed(2));
      } else if (call.talkSeconds > 0) {
        call.costInr = Number(((call.talkSeconds / 60) * 0.45).toFixed(2));
      }
      call.callCost = call.costInr;

      if (finalStatus === 'missed') {
        mockDb.tasks.unshift({
          id: `tsk-missed-${Date.now()}`,
          title: `Missed call callback: ${call.customerName || call.maskedFrom}`,
          description: `Inbound missed call (${call.maskedFrom}). Call back promptly.`,
          column: 'todo',
          priority: 'High',
          assignee: call.agentName || 'Assigned Agent',
          accountNumber: call.accountNumber || 'NEW-LEAD',
          dueDate: new Date().toISOString().slice(0, 10),
          tags: ['Missed Call', 'Callback'],
        });
        mockDb.notifications.unshift({
          id: `ntf-missed-${Date.now()}`,
          title: 'Missed Inbound Call',
          message: `Missed call from ${call.customerName || call.maskedFrom}. Callback task created.`,
          accountNumber: call.accountNumber,
          severity: 'warning',
          read: false,
          createdAt: endedAtIso,
        });
        io.emit('badge:counts', mockDb.getBadgeCounts());
        io.emit('call:missed', call);
      }

      if (call.talkSeconds > 0 && telephonyStore.compliance.recordingEnabled) {
        if (call.recordingStatus !== 'ready' && call.recordingStatus !== 'invalid') {
          call.recordingStatus = 'processing';
        }
      } else {
        call.recordingStatus = 'none';
        call.recordingReady = false;
      }

      io.emit('call:ended', call);
      saveDatabase();
    });
  };

  const handleStatus = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || req.body.DialALegUUID || '');
    const dialBLegUuid = String(req.body.DialBLegUUID || '');
    const eventName = String(req.body.Event || req.body.DialAction || req.body.CallStatus || '').toLowerCase();
    res.status(200).json({ ok: true });

    setImmediate(() => {
      if (!callUuid) return;
      telephonyStore.webhookLogs.unshift({
        id: `wh-st-${Date.now()}`,
        event: eventName || 'status',
        callUuid,
        verified: true,
        receivedAt: new Date().toISOString(),
      });

      const call = telephonyStore.calls.find(
        (c) =>
          c.callUuid === callUuid ||
          c.vobizCallUuid === callUuid ||
          (dialBLegUuid && (c.callUuid === dialBLegUuid || c.vobizCallUuid === dialBLegUuid)),
      );
      if (!call) return;

      if (eventName.includes('answer') || eventName === 'in-progress' || eventName === 'connected') {
        call.status = 'in-progress';
        if (!call.answeredAt) {
          call.answeredAt = new Date().toISOString();
          if (telephonyStore.compliance.recordingEnabled && call.vobizCallUuid) {
            void provider?.startCallRecording?.(call.vobizCallUuid);
          }
        }
      } else if (eventName.includes('ring')) {
        call.status = 'ringing';
      } else if (eventName.includes('busy')) {
        call.status = 'busy';
      } else if (eventName.includes('reject')) {
        call.status = 'rejected';
      } else if (eventName.includes('no-answer') || eventName.includes('no_answer')) {
        call.status = call.direction === 'inbound' ? 'missed' : 'no_answer';
      } else if (eventName.includes('fail')) {
        call.status = 'failed';
      }

      io.emit('call:updated', call);
      saveDatabase();
    });
  };

  const handleRecording = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || req.body.DialALegUUID || '');
    const recordUrl = String(req.body.RecordUrl || req.body.RecordingUrl || req.body.Url || '');
    res.status(200).json({ ok: true });

    setImmediate(async () => {
      if (!callUuid) return;
      const eventKey = `recording:${callUuid}:${recordUrl}`;
      if (telephonyStore.processedEvents.has(eventKey)) return;
      telephonyStore.processedEvents.add(eventKey);

      const call = telephonyStore.calls.find(
        (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid || c.sipCallId === callUuid,
      );
      if (!call) return;

      if (recordUrl && /^https?:\/\//i.test(recordUrl)) {
        call.remoteRecordingUrl = recordUrl;
      }
      call.recordingStatus = 'processing';
      io.emit('call:updated', call);

      // Retry fetching from Vobiz with backoff (0s, 3s, 6s) and validate quality on server
      if (provider?.fetchRecordingAudio) {
        const delaysMs = [0, 3000, 6000];
        for (const waitMs of delaysMs) {
          if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
          const audio = await provider.fetchRecordingAudio(call);
          if (audio) {
            call.recordingReady = true;
            call.recordingStatus = 'ready';
            call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
            io.emit('call:recording_ready', { callUuid: call.callUuid, recordingUrl: call.recordingUrl });
            io.emit('call:updated', call);
            saveDatabase();
            return;
          }
          if (String(call.recordingStatus) === 'invalid') return;
        }
      }
    });
  };

  router.post('/answer', guard, handleAnswer);
  router.post('/ring', guard, handleStatus);
  router.post('/hangup', guard, handleHangup);
  router.post('/status', guard, handleStatus);
  router.post('/recording', guard, handleRecording);
  router.post('/:secret/answer', guard, handleAnswer);
  router.post('/:secret/ring', guard, handleStatus);
  router.post('/:secret/hangup', guard, handleHangup);
  router.post('/:secret/status', guard, handleStatus);
  router.post('/:secret/recording', guard, handleRecording);

  return router;
}
