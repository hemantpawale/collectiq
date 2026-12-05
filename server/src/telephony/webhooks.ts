import crypto from 'crypto';
import express, { NextFunction, Request, Response, Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { mockDb } from '../data/mockDb.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import { buildInboundAnswerXml } from './routing.ts';
import { telephonyStore } from './store.ts';
import { TelephonyProvider } from './provider.ts';
import { CallLifecycleStatus } from './types.ts';

export function verifyVobizSignature(req: Request): boolean {
  const authToken = process.env.VOBIZ_AUTH_TOKEN;
  const sigV3 = req.header('X-Vobiz-Signature-V3');
  const sigV2 = req.header('X-Vobiz-Signature-V2');
  const nonce = req.header('X-Vobiz-Signature-V3-Nonce') || req.header('X-Vobiz-Signature-V2-Nonce') || '';

  // Replay protection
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

  // Optional IP allow-list
  const allowList = process.env.VOBIZ_IP_ALLOWLIST;
  if (allowList) {
    const allowed = allowList.split(',').map((s) => s.trim()).filter(Boolean);
    const reqIp = req.ip || '';
    if (allowed.length > 0 && !allowed.some((ip) => reqIp.includes(ip))) {
      return false;
    }
  }

  // Secret path token verification (used for /:secret/answer, /:secret/hangup, etc.)
  const expectedSecret = (process.env.VOBIZ_WEBHOOK_SECRET || '').trim();
  if (expectedSecret && req.params.secret) {
    return req.params.secret === expectedSecret;
  }

  // In mock mode or when no Vobiz signature header is sent in dev, allow if mock
  const signature = sigV3 || sigV2;
  if (!signature) {
    return process.env.TELEPHONY_PROVIDER !== 'vobiz';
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
    const callUuid = String(req.body.CallUUID || `vbz-${Date.now()}`);
    const from = String(req.body.From || '+919820000000');
    const to = String(req.body.To || telephonyStore.numbers[0]?.number || '+918045681001');
    const direction = String(req.query.dir || req.body.Direction || 'inbound').toLowerCase().startsWith('outbound')
      ? 'outbound'
      : 'inbound';

    const routed = buildInboundAnswerXml({ from, to, callUuid });
    let responseXml = routed.xml;
    if (direction === 'outbound') {
      const normalizedTo = normalizeToE164(to) || to;
      const agentBridgePhone = process.env.TEST_PHONE_1 ? normalizeToE164(process.env.TEST_PHONE_1) || '' : '';
      const callerDid = normalizeToE164(from) || process.env.VOBIZ_CALLER_ID || '+918064272029';
      const activeOutbound = telephonyStore.calls.find(
        (c) =>
          c.direction === 'outbound' &&
          (c.callUuid === callUuid || c.vobizCallUuid === callUuid || normalizeToE164(c.to) === normalizedTo),
      );
      const realSipEp = telephonyStore.endpoints.find(
        (ep) =>
          ep.registered &&
          ep.endpointId &&
          !ep.endpointId.startsWith('vobiz-ep-') &&
          ep.agentId === activeOutbound?.agentId,
      );

      if (realSipEp) {
        // Direct two-way human audio bridge to agent's registered WebRTC/SIP softphone
        responseXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Dial timeout="30" callerId="${callerDid}">\n    <User>${realSipEp.sipUri}</User>\n  </Dial>\n</Response>`;
      } else if (agentBridgePhone && agentBridgePhone !== normalizedTo) {
        // Direct two-way human audio bridge without AI/TTS greeting
        responseXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Dial timeout="30" callerId="${callerDid}">\n    <Number>${agentBridgePhone}</Number>\n  </Dial>\n</Response>`;
      } else {
        // Direct open channel without AI/TTS announcement
        responseXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Wait length="30"/>\n</Response>`;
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

      const normalizedFrom = normalizeToE164(from) || from;
      const normalizedTo = normalizeToE164(to) || to;
      const account = mockDb.accounts.find(
        (a) => normalizeToE164(a.phone) === normalizedFrom || a.id === routed.accountId,
      );
      const agent = mockDb.users.find((u) => u.id === routed.agentId) || mockDb.users[0];

      let record =
        telephonyStore.calls.find((c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid) ||
        (direction === 'outbound'
          ? telephonyStore.calls.find(
              (c) =>
                c.direction === 'outbound' &&
                ['initiating', 'ringing'].includes(c.status) &&
                normalizeToE164(c.to) === normalizedTo,
            )
          : undefined);
      if (record) {
        record.vobizCallUuid = callUuid;
        record.status = 'in-progress';
        if (!record.answeredAt) record.answeredAt = new Date().toISOString();
        io.emit('call:updated', record);
      } else if (direction === 'inbound') {
        record = {
          id: `tcall-${Date.now()}`,
          callUuid,
          direction: 'inbound',
          from,
          to,
          maskedFrom: maskPhoneNumber(from),
          maskedTo: to,
          accountId: account?.id,
          accountNumber: account?.accountNumber,
          customerName: account?.customerName || 'Unknown Caller',
          overdueAmount: account?.overdueAmount,
          agentId: agent?.id,
          agentName: agent?.name,
          status: 'ringing',
          startedAt: new Date().toISOString(),
          durationSec: 0,
          billsec: 0,
          costInr: 0,
          recordingReady: false,
        };
        telephonyStore.calls.unshift(record);
        io.emit('call:incoming', record);
      }
      if (telephonyStore.compliance.recordingEnabled && callUuid) {
        void provider?.startCallRecording?.(callUuid);
      }
    });
  };

  const handleHangup = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || '');
    const duration = Number(req.body.Duration || req.body.BillDuration || 0);
    const cause = String(req.body.HangupCause || 'NORMAL_CLEARING');
    const callStatusRaw = String(req.body.CallStatus || 'completed').toLowerCase();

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
        (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
      );
      if (!call) return;

      const isMissed =
        callStatusRaw === 'no-answer' ||
        callStatusRaw === 'missed' ||
        cause === 'NO_ANSWER' ||
        (call.direction === 'inbound' && duration === 0);

      const billedCostRaw = Number(
        req.body.TotalCost ?? req.body.TotalAmount ?? req.body.Amount ?? req.body.Cost,
      );
      call.status = isMissed ? 'missed' : 'completed';
      call.durationSec = duration;
      call.durationSeconds = duration;
      call.billsec = duration;
      call.endedAt = new Date().toISOString();
      call.hangupCause = cause;
      call.costInr =
        Number.isFinite(billedCostRaw) && billedCostRaw >= 0
          ? Number(billedCostRaw.toFixed(2))
          : Number(((duration / 60) * 0.45).toFixed(2));
      call.callCost = call.costInr;

      if (isMissed) {
        // Auto-create callback task & notification
        mockDb.tasks.unshift({
          id: `tsk-missed-${Date.now()}`,
          title: `Missed call callback: ${call.customerName || call.maskedFrom}`,
          description: `Inbound missed call (${call.maskedFrom}). Call back promptly.`,
          column: 'todo',
          priority: 'High',
          assignee: call.agentName || 'Rohan Verma',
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
          createdAt: new Date().toISOString(),
        });
        io.emit('badge:counts', mockDb.getBadgeCounts());
        io.emit('call:missed', call);
      }
      call.recordingReady = true;
      if (!call.recordingUrl) {
        call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
      }
      io.emit('call:ended', call);
    });
  };

  const handleStatus = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || '');
    const statusRaw = String(req.body.CallStatus || '').toLowerCase() as CallLifecycleStatus;
    res.status(200).json({ ok: true });

    setImmediate(() => {
      if (!callUuid) return;
      const call = telephonyStore.calls.find(
        (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
      );
      if (call && statusRaw) {
        call.status = statusRaw;
        if (statusRaw === 'in-progress' && !call.answeredAt) {
          call.answeredAt = new Date().toISOString();
        }
        io.emit('call:updated', call);
      }
    });
  };

  const handleRecording = (req: Request, res: Response) => {
    const callUuid = String(req.body.CallUUID || '');
    const recordUrl = String(req.body.RecordUrl || req.body.RecordingUrl || '');
    res.status(200).json({ ok: true });

    setImmediate(() => {
      if (!callUuid) return;
      const eventKey = `recording:${callUuid}`;
      if (telephonyStore.processedEvents.has(eventKey)) return;
      telephonyStore.processedEvents.add(eventKey);

      const call = telephonyStore.calls.find(
        (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
      );
      if (call) {
        call.recordingReady = true;
        if (recordUrl && /^https?:\/\//i.test(recordUrl)) {
          call.remoteRecordingUrl = recordUrl;
        }
        call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
        io.emit('call:recording_ready', { callUuid: call.callUuid, recordingUrl: call.recordingUrl });
      }
    });
  };

  router.post('/answer', guard, handleAnswer);
  router.post('/hangup', guard, handleHangup);
  router.post('/status', guard, handleStatus);
  router.post('/recording', guard, handleRecording);
  router.post('/:secret/answer', guard, handleAnswer);
  router.post('/:secret/hangup', guard, handleHangup);
  router.post('/:secret/status', guard, handleStatus);
  router.post('/:secret/recording', guard, handleRecording);

  return router;
}
