import { Server as SocketIOServer } from 'socket.io';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { encryptSecret } from './crypto.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import {
  detectAudioContainer,
  readStoredRecording,
  saveRecordingFile,
  uploadRecordingPersistent,
  validateRecordingAudio,
} from './recordingService.ts';
import { telephonyStore } from './store.ts';
import { SipEndpoint, TelephonyCallRecord, TelephonyProviderMode, VobizNumber } from './types.ts';

export function deriveRegionFromE164(e164: string): string {
  const d = e164.replace(/\D/g, '');
  if (d.startsWith('9180')) return 'Karnataka';
  if (d.startsWith('9179')) return 'Gujarat';
  if (d.startsWith('9122') || d.startsWith('9120')) return 'Maharashtra';
  if (d.startsWith('9111')) return 'Delhi NCR';
  if (d.startsWith('9144')) return 'Tamil Nadu';
  if (d.startsWith('9140')) return 'Telangana';
  if (d.startsWith('9133')) return 'West Bengal';
  return 'India';
}

export interface PlaceCallInput {
  from: string;
  to: string;
  answerUrl: string;
  hangupUrl: string;
  ringUrl?: string;
  fallbackUrl?: string;
  accountId?: string;
  accountNumber?: string;
  customerName?: string;
  overdueAmount?: number;
  agentId?: string;
  agentName?: string;
  campaign?: string;
}

export interface AccountBalanceDetails {
  balanceInr: number;
  availableBalance: number;
  reservedFunds: number;
  promotionalBalance: number;
  currency: string;
  lowBalanceThreshold: number;
  status: string;
  accountName?: string;
}

export interface VobizTransaction {
  id: string;
  type: string;
  amount: number;
  currency: string;
  description: string;
  reference?: string;
  referenceType?: string;
  status: string;
  createdAt: string;
}

export interface RemoteVobizEndpoint {
  endpointId: string;
  username: string;
  sipUri: string;
  applicationId: string | null;
}

export interface RemoteVobizApplication {
  appId: string;
  appName: string;
  answerUrl: string;
  hangupUrl: string;
}

export interface TelephonyProvider {
  readonly mode: TelephonyProviderMode;
  placeCall(input: PlaceCallInput): Promise<TelephonyCallRecord>;
  hangup(callUuid: string): Promise<void>;
  hold(callUuid: string, onHold: boolean): Promise<void>;
  transfer(callUuid: string, target: string, mode: 'blind' | 'attended'): Promise<void>;
  sendDigits(callUuid: string, digits: string): Promise<void>;
  getRecording(callUuid: string): Promise<{ url?: string; ready: boolean; status?: string; error?: string }>;
  fetchRecordingAudio?(
    call: TelephonyCallRecord,
  ): Promise<{ buffer: Buffer; contentType: string; ext: string } | null>;
  startCallRecording?(callUuid: string): Promise<void>;
  listCalls(): Promise<TelephonyCallRecord[]>;
  createEndpoint(username: string, password: string, agentId: string, agentName: string): Promise<SipEndpoint>;
  deleteEndpoint(endpointId: string): Promise<void>;
  testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }>;
  syncCdrs(): Promise<{ synced: number; updated: number }>;
  supervisorControl(
    callUuid: string,
    mode: 'listen' | 'whisper' | 'barge' | 'force-end',
  ): Promise<void>;
  getAccountBalance(currency?: string): Promise<AccountBalanceDetails>;
  getTransactions(): Promise<VobizTransaction[]>;
  getPurchasedNumbers(): Promise<Array<{ number: string; alias?: string; region?: string; active: boolean }>>;
  syncDids?(): Promise<VobizNumber[]>;
  attachDidToApp?(e164: string): Promise<VobizNumber | null>;
  setupApplication(answerUrl: string, hangupUrl: string): Promise<{ applicationId: string; message: string }>;
  ensureVobizProvisioned?(publicBaseUrl: string): Promise<void>;
  listRemoteEndpoints?(): Promise<RemoteVobizEndpoint[]>;
  listRemoteApplications?(): Promise<RemoteVobizApplication[]>;
}

export class VobizProvider implements TelephonyProvider {
  readonly mode = 'vobiz' as const;
  private baseUrl = (process.env.VOBIZ_BASE_URL || 'https://api.vobiz.ai').replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
  private authId = (process.env.VOBIZ_AUTH_ID || '').trim();
  private authToken = (process.env.VOBIZ_AUTH_TOKEN || '').trim();
  private io?: SocketIOServer;

  constructor(io?: SocketIOServer) {
    this.io = io;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.authId || !this.authToken) {
      throw new Error('VOBIZ_AUTH_ID and VOBIZ_AUTH_TOKEN are required');
    }
    telephonyStore.apiRequestsCount += 1;
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-ID': this.authId,
        'X-Auth-Token': this.authToken,
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      telephonyStore.apiErrorsCount += 1;
      const text = await res.text().catch(() => '');
      throw new Error(`Vobiz API error (${res.status}): ${text || res.statusText}`);
    }
    return (await res.json().catch(() => ({}))) as T;
  }

  async placeCall(input: PlaceCallInput): Promise<TelephonyCallRecord> {
    const data = await this.request<{ request_uuid?: string; call_uuid?: string }>(
      `/api/v1/Account/${this.authId}/Call/`,
      {
        method: 'POST',
        body: JSON.stringify({
          from: input.from,
          to: input.to,
          answer_url: input.answerUrl,
          answer_method: 'POST',
          hangup_url: input.hangupUrl,
          hangup_method: 'POST',
          ...(input.ringUrl ? { ring_url: input.ringUrl, ring_method: 'POST' } : {}),
          ...(input.fallbackUrl ? { fallback_url: input.fallbackUrl, fallback_method: 'POST' } : {}),
        }),
      },
    );

    const callUuid = data.call_uuid || data.request_uuid || `vbz-${Date.now()}`;
    const record: TelephonyCallRecord = {
      id: `tcall-${Date.now()}`,
      callUuid,
      vobizCallUuid: data.call_uuid || data.request_uuid,
      source: 'api',
      direction: 'outbound',
      from: input.from,
      to: input.to,
      maskedFrom: input.from,
      maskedTo: maskPhoneNumber(input.to),
      accountId: input.accountId,
      accountNumber: input.accountNumber,
      customerName: input.customerName,
      overdueAmount: input.overdueAmount,
      agentId: input.agentId,
      agentName: input.agentName,
      campaign: input.campaign,
      status: 'dialing',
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
    this.io?.emit('call:updated', record);
    saveDatabase();
    return record;
  }

  async hangup(callUuid: string): Promise<void> {
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid || c.sipCallId === callUuid,
    );
    const uuidsToTerminate = Array.from(
      new Set([callUuid, call?.vobizCallUuid, call?.callUuid].filter((u): u is string => Boolean(u))),
    );
    for (const id of uuidsToTerminate) {
      if (id.startsWith('webrtc-')) continue;
      try {
        await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(id)}/`, {
          method: 'DELETE',
        });
      } catch {
        // Call may already have disconnected on Vobiz; reconcile local state cleanly
      }
    }
    if (call) {
      const nowIso = new Date().toISOString();
      call.endedAt = call.endedAt || nowIso;
      if (call.answeredAt) {
        const talkSec = Math.max(0, Math.round((Date.parse(call.endedAt) - Date.parse(call.answeredAt)) / 1000));
        call.talkSeconds = talkSec;
        call.durationSec = talkSec;
        call.durationSeconds = talkSec;
        call.billsec = talkSec;
        call.status = 'completed';
        if (talkSec > 0 && telephonyStore.compliance.recordingEnabled && call.recordingStatus !== 'ready' && call.recordingStatus !== 'invalid') {
          call.recordingStatus = 'processing';
        }
      } else {
        call.talkSeconds = 0;
        call.durationSec = 0;
        call.durationSeconds = 0;
        call.billsec = 0;
        if (!['busy', 'failed', 'rejected', 'missed', 'no_answer'].includes(call.status)) {
          call.status = call.direction === 'inbound' ? 'missed' : 'no_answer';
        }
        call.recordingReady = false;
        call.recordingStatus = 'none';
      }
      this.io?.emit('call:ended', call);
      saveDatabase();
    }
  }

  async hold(callUuid: string, onHold: boolean): Promise<void> {
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid || c.sipCallId === callUuid,
    );
    if (call) {
      call.status = onHold ? 'on_hold' : 'connected';
      this.io?.emit('call:updated', call);
    }
  }

  async transfer(callUuid: string, target: string, _mode: 'blind' | 'attended'): Promise<void> {
    const publicBase = process.env.PUBLIC_BASE_URL || 'https://collectiq-kx6d.onrender.com';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';
    await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(callUuid)}/`, {
      method: 'POST',
      body: JSON.stringify({
        legs: 'aleg',
        aleg_url: `${publicBase}/webhooks/vobiz${secret}/answer?transferTo=${encodeURIComponent(target)}`,
        aleg_method: 'POST',
      }),
    });
  }

  async sendDigits(callUuid: string, digits: string): Promise<void> {
    await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(callUuid)}/DTMF/`, {
      method: 'POST',
      body: JSON.stringify({ digits }),
    });
  }

  async getRecording(callUuid: string): Promise<{ url?: string; ready: boolean; status?: string; error?: string }> {
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid || c.sipCallId === callUuid,
    );
    return {
      url: call?.recordingUrl,
      ready: Boolean(call?.recordingReady),
      status: call?.recordingStatus,
      error: call?.recordingValidationError,
    };
  }

  async startCallRecording(callUuid: string): Promise<void> {
    if (!callUuid || callUuid.startsWith('webrtc-')) return;
    const publicBase = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
    const secret = (process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET)
      ? `/${process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET}`
      : '';
    try {
      await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(callUuid)}/Record/`, {
        method: 'POST',
        body: JSON.stringify({
          time_limit: 3600,
          file_format: 'mp3',
          record_channel_type: 'stereo',
          ...(publicBase
            ? {
                callback_url: `${publicBase}/webhooks/vobiz${secret}/recording`,
                callback_method: 'POST',
              }
            : {}),
        }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not enabled|recording disabled|403/i.test(msg)) {
        const call = telephonyStore.calls.find(
          (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
        );
        if (call) {
          call.recordingStatus = 'invalid';
          call.recordingValidationError = 'Recording is not enabled on the Vobiz account; contact Vobiz support';
          saveDatabase();
        }
      }
    }
  }

  async fetchRecordingAudio(
    call: TelephonyCallRecord,
  ): Promise<{ buffer: Buffer; contentType: string; ext: string } | null> {
    const cached = readStoredRecording(call.recordingPath);
    if (cached) {
      const detected = detectAudioContainer(cached);
      return { buffer: cached, contentType: detected.contentType, ext: detected.ext };
    }

    let remoteUrl = call.remoteRecordingUrl;
    if (!remoteUrl) {
      const lookupIds = [call.vobizCallUuid, call.callUuid, call.sipCallId].filter((v): v is string => Boolean(v));
      for (const uid of lookupIds) {
        try {
          const data = await this.request<{
            objects?: Array<{ call_uuid?: string; recording_url?: string; url?: string; recording_id?: string }>;
          }>(`/api/v1/Account/${this.authId}/Recording/?call_uuid=${encodeURIComponent(uid)}`);
          const match = data.objects?.find((o) => o.recording_url || o.url) || data.objects?.[0];
          if (match) {
            remoteUrl =
              match.recording_url ||
              match.url ||
              (match.recording_id
                ? `https://media.vobiz.ai/v1/Account/${this.authId}/Recording/${match.recording_id}.mp3`
                : undefined);
            if (remoteUrl) {
              call.remoteRecordingUrl = remoteUrl;
              break;
            }
          }
        } catch {
          // continue checking
        }
      }
    }

    // Fallback scan of recent recordings if VOBIZ used a child B-leg UUID
    if (!remoteUrl) {
      try {
        const list = await this.request<{
          objects?: Array<{
            call_uuid?: string;
            recording_url?: string;
            recording_start_time?: string;
          }>;
        }>(`/api/v1/Account/${this.authId}/Recording/?limit=30`);
        const callIds = new Set([call.callUuid, call.vobizCallUuid, call.sipCallId].filter(Boolean));
        const direct = list.objects?.find((r) => r.call_uuid && callIds.has(r.call_uuid));
        if (direct?.recording_url) {
          remoteUrl = direct.recording_url;
          call.remoteRecordingUrl = remoteUrl;
        }
      } catch {
        // ignore fallback lookup failure
      }
    }

    if (!remoteUrl) return null;

    const downloadRes = await fetch(remoteUrl, {
      headers: {
        'X-Auth-ID': this.authId,
        'X-Auth-Token': this.authToken,
      },
    });
    if (!downloadRes.ok) {
      return null;
    }

    const arrayBuf = await downloadRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const detected = detectAudioContainer(buffer);

    const validation = validateRecordingAudio(buffer, call.talkSeconds || call.durationSec);
    if (!validation.valid) {
      call.recordingStatus = 'invalid';
      call.recordingReady = false;
      call.recordingValidationError = validation.reason || 'Recording failed quality validation';
      mockDb.notifications.unshift({
        id: `ntf-rec-invalid-${Date.now()}`,
        title: 'Call Recording Validation Alert',
        message: `Call ${call.callUuid} recording rejected: ${call.recordingValidationError}`,
        accountNumber: call.accountNumber,
        severity: 'warning',
        read: false,
        createdAt: new Date().toISOString(),
      });
      this.io?.emit('call:recording_invalid', {
        callUuid: call.callUuid,
        reason: call.recordingValidationError,
      });
      this.io?.emit('call:updated', call);
      saveDatabase();
      return null;
    }

    const storedPath = saveRecordingFile(call.callUuid, buffer, detected.ext);
    const cloudUpload = await uploadRecordingPersistent(call.callUuid, buffer, detected.ext);
    if (cloudUpload?.url) {
      call.remoteRecordingUrl = cloudUpload.url;
    }
    call.recordingPath = storedPath;
    call.recordingDuration = validation.durationSec;
    call.recordingChannels = validation.channels;
    call.recordingSizeBytes = buffer.length;
    call.recordingStatus = 'ready';
    call.recordingReady = true;
    call.recordingValidationError = undefined;
    call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
    saveDatabase();
    return {
      buffer,
      contentType: detected.contentType,
      ext: detected.ext,
    };
  }

  async listCalls(): Promise<TelephonyCallRecord[]> {
    return telephonyStore.calls;
  }

  async listRemoteEndpoints(): Promise<RemoteVobizEndpoint[]> {
    const res = await this.request<{
      objects?: Array<{
        endpoint_id?: string;
        username?: string;
        sip_uri?: string;
        application?: string | null;
      }>;
    }>(`/api/v1/Account/${this.authId}/Endpoint/`);
    return (res.objects || []).map((e) => ({
      endpointId: String(e.endpoint_id || ''),
      username: String(e.username || ''),
      sipUri: String(e.sip_uri || `sip:${e.username}@registrar.vobiz.ai`),
      applicationId: e.application || null,
    }));
  }

  async listRemoteApplications(): Promise<RemoteVobizApplication[]> {
    const res = await this.request<{
      objects?: Array<{
        app_id?: string;
        app_name?: string;
        answer_url?: string;
        hangup_url?: string;
      }>;
    }>(`/api/v1/Account/${this.authId}/Application/`);
    return (res.objects || []).map((a) => ({
      appId: String(a.app_id || ''),
      appName: String(a.app_name || ''),
      answerUrl: String(a.answer_url || ''),
      hangupUrl: String(a.hangup_url || ''),
    }));
  }

  async createEndpoint(
    username: string,
    password: string,
    agentId: string,
    agentName: string,
  ): Promise<SipEndpoint> {
    // VOBIZ enforces strictly alphanumeric SIP endpoint usernames (no underscores/hyphens)
    const cleanUsername = username.replace(/[^a-zA-Z0-9]/g, '') || `solvance${Date.now().toString().slice(-6)}`;
    const payload: Record<string, unknown> = {
      username: cleanUsername,
      password,
      alias: agentName || cleanUsername,
    };
    if (telephonyStore.applicationId && telephonyStore.applicationId !== 'app-solvance-main') {
      payload.app_id = telephonyStore.applicationId;
    }

    const res = await this.request<{ endpoint_id?: string; sip_uri?: string; username?: string }>(
      `/api/v1/Account/${this.authId}/Endpoint/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    const ep: SipEndpoint = {
      id: `ep-${Date.now()}`,
      endpointId: res.endpoint_id || `vbz-ep-${Date.now()}`,
      username: res.username || cleanUsername,
      password: encryptSecret(password),
      sipUri: res.sip_uri || `sip:${res.username || cleanUsername}@registrar.vobiz.ai`,
      agentId,
      agentName,
      registered: false,
      lastRegisteredAt: new Date().toISOString(),
    };
    telephonyStore.endpoints.push(ep);
    saveDatabase();
    return ep;
  }

  async deleteEndpoint(endpointId: string): Promise<void> {
    await this.request(`/api/v1/Account/${this.authId}/Endpoint/${encodeURIComponent(endpointId)}/`, {
      method: 'DELETE',
    });
    const idx = telephonyStore.endpoints.findIndex((e) => e.endpointId === endpointId || e.id === endpointId);
    if (idx !== -1) telephonyStore.endpoints.splice(idx, 1);
    saveDatabase();
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.request(`/api/v1/Account/${this.authId}/balance/INR`);
      return { ok: true, message: 'Connected to Vobiz REST API', latencyMs: Date.now() - start };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Vobiz connection failed',
        latencyMs: Date.now() - start,
      };
    }
  }

  async syncCdrs(): Promise<{ synced: number; updated: number }> {
    const [cdrRes, recRes] = await Promise.all([
      this.request<{
        objects?: Array<{
          uuid?: string;
          call_uuid?: string;
          parent_call_uuid?: string;
          billsec?: number;
          duration?: number;
          total_cost?: number | string;
          cost?: number | string;
          total_amount?: number | string;
          answer_time?: string;
          end_time?: string;
          hangup_cause?: string;
          hangup_cause_code?: string | number;
          hangup_source?: string;
        }>;
      }>(`/api/v1/Account/${this.authId}/cdr?limit=50`).catch(() => ({ objects: [] })),
      this.request<{
        objects?: Array<{
          call_uuid?: string;
          recording_id?: string;
          recording_url?: string;
          recording_duration_ms?: number;
        }>;
      }>(`/api/v1/Account/${this.authId}/Recording/?limit=50`).catch(() => ({ objects: [] })),
    ]);

    const rows = cdrRes.objects || [];
    const recMap = new Map<string, { url: string; id?: string; durationSec?: number }>();
    for (const r of recRes.objects || []) {
      if (r.call_uuid && r.recording_url) {
        recMap.set(r.call_uuid, {
          url: r.recording_url,
          id: r.recording_id,
          durationSec: typeof r.recording_duration_ms === 'number' ? Math.round(r.recording_duration_ms / 1000) : undefined,
        });
      }
    }

    let updated = 0;
    for (const row of rows) {
      const uid = row.call_uuid || row.uuid;
      const parentUid = row.parent_call_uuid;
      if (!uid) continue;
      const existing = telephonyStore.calls.find(
        (c) =>
          c.callUuid === uid ||
          c.vobizCallUuid === uid ||
          c.sipCallId === uid ||
          (parentUid && (c.callUuid === parentUid || c.vobizCallUuid === parentUid)),
      );
      if (!existing) continue;

      const billsec = Number(row.billsec ?? 0);
      existing.billsec = Number.isFinite(billsec) ? billsec : 0;
      existing.talkSeconds = existing.billsec;
      existing.durationSec = existing.billsec;
      existing.durationSeconds = existing.billsec;

      if (row.answer_time) existing.answeredAt = row.answer_time;
      if (row.end_time) existing.endedAt = row.end_time;
      if (row.hangup_cause) existing.hangupCause = row.hangup_cause;
      if (row.hangup_cause_code !== undefined) existing.hangupCauseCode = String(row.hangup_cause_code);
      if (row.hangup_source) existing.hangupSource = row.hangup_source;
      if (parentUid) existing.parentCallUuid = parentUid;

      const rawCost = Number(row.total_cost ?? row.cost ?? row.total_amount);
      if (Number.isFinite(rawCost) && rawCost >= 0) {
        existing.costInr = Number(rawCost.toFixed(2));
        existing.callCost = existing.costInr;
      }

      if (existing.billsec <= 0 && !existing.answeredAt) {
        existing.status = existing.direction === 'inbound' ? 'missed' : 'no_answer';
        existing.recordingReady = false;
        existing.recordingStatus = 'none';
      } else if (existing.billsec > 0 && existing.status !== 'completed') {
        existing.status = 'completed';
      }

      const recMeta = recMap.get(uid) || (parentUid ? recMap.get(parentUid) : undefined);
      if (recMeta) {
        existing.remoteRecordingUrl = recMeta.url;
        if (recMeta.id) existing.recordingId = recMeta.id;
        if (recMeta.durationSec !== undefined) existing.recordingDuration = recMeta.durationSec;
        if (existing.recordingStatus !== 'ready' && existing.recordingStatus !== 'invalid') {
          existing.recordingStatus = 'processing';
        }
      }
      updated += 1;
    }

    if (updated > 0) saveDatabase();
    return { synced: rows.length, updated };
  }

  async supervisorControl(
    callUuid: string,
    mode: 'listen' | 'whisper' | 'barge' | 'force-end',
  ): Promise<void> {
    if (mode === 'force-end') {
      await this.hangup(callUuid);
      return;
    }
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid);
    if (call) {
      call.supervisorMode = mode;
      this.io?.emit('call:updated', call);
    }
  }

  async getAccountBalance(currency = 'INR'): Promise<AccountBalanceDetails> {
    const data = await this.request<{
      balance?: number;
      available_balance?: number;
      reserved_funds?: number;
      promotional_balance?: number;
      currency?: string;
      low_balance_threshold?: number;
      status?: string;
    }>(`/api/v1/Account/${this.authId}/balance/${encodeURIComponent(currency)}`);

    const avail = Number(data.available_balance ?? data.balance ?? telephonyStore.walletBalanceInr);
    const reserved = Number(data.reserved_funds ?? 0);
    const promo = Number(data.promotional_balance ?? 0);
    const threshold = Number(data.low_balance_threshold ?? telephonyStore.compliance.lowWalletWarningInr);

    if (!Number.isNaN(avail)) {
      telephonyStore.walletBalanceInr = avail;
    }
    return {
      balanceInr: telephonyStore.walletBalanceInr,
      availableBalance: Number.isNaN(avail) ? telephonyStore.walletBalanceInr : avail,
      reservedFunds: Number.isNaN(reserved) ? 0 : reserved,
      promotionalBalance: Number.isNaN(promo) ? 0 : promo,
      currency: data.currency || currency,
      lowBalanceThreshold: Number.isNaN(threshold) ? telephonyStore.compliance.lowWalletWarningInr : threshold,
      status: data.status || 'active',
      accountName: this.authId,
    };
  }

  async getTransactions(): Promise<VobizTransaction[]> {
    const data = await this.request<{
      transactions?: Array<{
        id?: string;
        type?: string;
        amount?: number;
        currency?: string;
        description?: string;
        reference?: string;
        reference_type?: string;
        status?: string;
        created_at?: string;
      }>;
    }>(`/api/v1/Account/${this.authId}/transactions`);
    return (data.transactions || []).map((t, i) => ({
      id: t.id || `tx-${i}`,
      type: t.type || 'debit',
      amount: Number(t.amount || 0),
      currency: t.currency || 'INR',
      description: t.description || 'VOBIZ Voice Call',
      reference: t.reference,
      referenceType: t.reference_type,
      status: t.status || 'completed',
      createdAt: t.created_at || new Date().toISOString(),
    }));
  }

  async getPurchasedNumbers(): Promise<Array<{ number: string; alias?: string; region?: string; active: boolean }>> {
    const byNumber = new Map<string, { number: string; alias?: string; region?: string; active: boolean }>();
    try {
      const perPage = 100;
      for (let page = 1; page <= 10; page += 1) {
        const data = await this.request<{
          total?: number;
          meta?: { next?: string | null };
          items?: Array<{ number?: string; e164?: string; phone_number?: string; did?: string; alias?: string; region?: string; status?: string; active?: boolean }>;
          objects?: Array<{ number?: string; e164?: string; phone_number?: string; did?: string; alias?: string; region?: string; status?: string; active?: boolean }>;
          numbers?: Array<{ number?: string; e164?: string; phone_number?: string; did?: string; alias?: string; region?: string; status?: string; active?: boolean }>;
        }>(`/api/v1/Account/${this.authId}/Number/?page=${page}&per_page=${perPage}`);
        const list = data.items || data.objects || data.numbers || [];
        for (const n of list) {
          const raw = n.e164 || n.number || n.phone_number || n.did || '';
          const norm = normalizeToE164(raw);
          if (norm && !byNumber.has(norm)) {
            byNumber.set(norm, {
              number: norm,
              alias: n.alias,
              region: n.region,
              active: n.status ? n.status === 'active' : n.active !== false,
            });
          }
        }
        if (list.length === 0) break;
        if (typeof data.total === 'number' && byNumber.size >= data.total) break;
        if (!data.meta?.next && list.length < perPage) break;
      }
    } catch {
      // Fallback to env & stored numbers if VOBIZ Number API is temporarily unreachable
    }
    const envNum = process.env.VOBIZ_CALLER_ID ? normalizeToE164(process.env.VOBIZ_CALLER_ID) : null;
    if (envNum && !byNumber.has(envNum)) {
      byNumber.set(envNum, { number: envNum, active: true });
    }
    telephonyStore.numbers.forEach((n) => {
      const norm = normalizeToE164(n.number);
      if (norm && !byNumber.has(norm)) {
        byNumber.set(norm, { number: norm, active: true });
      }
    });
    return Array.from(byNumber.values());
  }

  async setupApplication(answerUrl: string, hangupUrl: string): Promise<{ applicationId: string; message: string }> {
    const apps = await this.listRemoteApplications().catch(() => []);
    const existing = apps.find((a) => a.appName === 'Solvance-Voice-App');

    let appId = existing?.appId || '';
    if (appId) {
      await this.request(`/api/v1/Account/${this.authId}/Application/${encodeURIComponent(appId)}/`, {
        method: 'POST',
        body: JSON.stringify({
          app_name: 'Solvance-Voice-App',
          answer_url: answerUrl,
          answer_method: 'POST',
          hangup_url: hangupUrl,
          hangup_method: 'POST',
        }),
      });
    } else {
      const data = await this.request<{ app_id?: string }>(
        `/api/v1/Account/${this.authId}/Application/`,
        {
          method: 'POST',
          body: JSON.stringify({
            app_name: 'Solvance-Voice-App',
            answer_url: answerUrl,
            answer_method: 'POST',
            hangup_url: hangupUrl,
            hangup_method: 'POST',
          }),
        },
      );
      appId = data.app_id || '';
    }

    if (appId) {
      telephonyStore.applicationId = appId;
      // Attach any remote endpoints whose application isn't already linked to Solvance-Voice-App
      const remoteEps = await this.listRemoteEndpoints().catch(() => []);
      for (const ep of remoteEps) {
        const linkedToApp = ep.applicationId && (ep.applicationId === appId || ep.applicationId.includes(appId));
        if (!linkedToApp) {
          await this.request(`/api/v1/Account/${this.authId}/Endpoint/${encodeURIComponent(ep.endpointId)}/`, {
            method: 'POST',
            body: JSON.stringify({ app_id: appId }),
          }).catch(() => undefined);
        }
      }
      saveDatabase();
    }
    return {
      applicationId: telephonyStore.applicationId,
      message: 'Solvance-Voice-App configured & linked to VOBIZ endpoints.',
    };
  }

  async syncDids(): Promise<VobizNumber[]> {
    const purchased = await this.getPurchasedNumbers();
    const nowIso = new Date().toISOString();
    const activeSet = new Set(purchased.filter((p) => p.active).map((p) => p.number));

    const existingMap = new Map<string, VobizNumber>();
    for (const n of telephonyStore.numbers) {
      const e164 = normalizeToE164(n.number) || n.number;
      existingMap.set(e164, n);
    }

    // Mark existing DIDs that are no longer active on VOBIZ as inactive (never hard-delete)
    for (const [e164, rec] of existingMap.entries()) {
      if (!activeSet.has(e164)) {
        rec.status = 'inactive';
        rec.active = false;
        rec.lastSyncedAt = nowIso;
      }
    }

    // Upsert active DIDs from VOBIZ
    const resultList: VobizNumber[] = [];
    for (let i = 0; i < purchased.length; i += 1) {
      const p = purchased[i];
      if (!p.active) continue;
      const region = p.region || deriveRegionFromE164(p.number);
      const existing = existingMap.get(p.number);
      if (existing) {
        existing.e164 = p.number;
        existing.number = p.number;
        existing.region = region;
        existing.label = `${p.number} (${region})`;
        existing.status = 'active';
        existing.active = true;
        existing.lastSyncedAt = nowIso;
        resultList.push(existing);
      } else {
        const item: VobizNumber = {
          id: `did-${Date.now()}-${i}`,
          e164: p.number,
          number: p.number,
          label: `${p.number} (${region})`,
          region,
          status: 'active',
          campaignDefault: 'Default',
          groupDefault: 'HQ',
          applicationId: telephonyStore.applicationId,
          attachedToApp: Boolean(telephonyStore.applicationId && telephonyStore.applicationId !== 'app-solvance-main'),
          isActiveInApp: true,
          isDefault: resultList.length === 0 && !Array.from(existingMap.values()).some((x) => x.isDefault),
          lastSyncedAt: nowIso,
          active: true,
        };
        resultList.push(item);
      }
    }

    // Preserve inactive records for audit history
    for (const rec of existingMap.values()) {
      if (rec.status === 'inactive' && !resultList.some((x) => x.number === rec.number)) {
        resultList.push(rec);
      }
    }
    telephonyStore.numbers = resultList;
    saveDatabase();
    return resultList;
  }

  async attachDidToApp(e164: string): Promise<VobizNumber | null> {
    const norm = normalizeToE164(e164);
    if (!norm) return null;
    const digits = norm.replace(/\D/g, '');
    const appId = telephonyStore.applicationId;
    if (appId && appId !== 'app-solvance-main') {
      await this.request(`/api/v1/Account/${this.authId}/Number/${encodeURIComponent(digits)}/`, {
        method: 'POST',
        body: JSON.stringify({ app_id: appId }),
      }).catch(() => undefined);
    }
    const found = telephonyStore.numbers.find((n) => n.number === norm || n.e164 === norm) || null;
    if (found) {
      found.attachedToApp = true;
      found.applicationId = appId;
      found.lastSyncedAt = new Date().toISOString();
      saveDatabase();
    }
    return found;
  }

  async ensureVobizProvisioned(publicBaseUrl: string): Promise<void> {
    if (!this.authId || !this.authToken) return;
    const base = publicBaseUrl.replace(/\/$/, '');
    const secret = (process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET)
      ? `/${process.env.WEBHOOK_SECRET || process.env.VOBIZ_WEBHOOK_SECRET}`
      : '';

    try {
      if (base.startsWith('https://')) {
        await this.setupApplication(
          `${base}/webhooks/vobiz${secret}/answer`,
          `${base}/webhooks/vobiz${secret}/hangup`,
        );
      }

      const appId = telephonyStore.applicationId;
      await this.syncDids();
      if (appId && appId !== 'app-solvance-main') {
        for (const n of telephonyStore.numbers.filter((x) => x.active)) {
          await this.attachDidToApp(n.number);
        }
      }

      const realLocal = telephonyStore.endpoints.filter(
        (e) => e.endpointId !== 'vobiz-ep-01' && !e.endpointId?.startsWith('mock-'),
      );
      if (realLocal.length === 0) {
        const remoteEps = await this.listRemoteEndpoints().catch(() => []);
        const reusable = remoteEps.find((e) => e.username.startsWith('solvance'));
        const generatedPass = `Sv${Math.random().toString(36).slice(2, 10)}A1`;
        if (reusable) {
          await this.request(
            `/api/v1/Account/${this.authId}/Endpoint/${encodeURIComponent(reusable.endpointId)}/`,
            {
              method: 'POST',
              body: JSON.stringify({
                password: generatedPass,
                ...(appId && appId !== 'app-solvance-main' ? { app_id: appId } : {}),
              }),
            },
          );
          telephonyStore.endpoints.push({
            id: `ep-${Date.now()}`,
            endpointId: reusable.endpointId,
            username: reusable.username,
            password: encryptSecret(generatedPass),
            sipUri: reusable.sipUri,
            agentId: 'usr-0',
            agentName: 'Super Admin',
            registered: false,
            lastRegisteredAt: new Date().toISOString(),
          });
          saveDatabase();
        } else {
          // Alphanumeric ONLY (VOBIZ rejects underscores with 400)
          const uname = `solvancesa${Date.now().toString().slice(-4)}`;
          await this.createEndpoint(uname, generatedPass, 'usr-0', 'Super Admin');
        }
      }
      console.log('[Vobiz] Auto-provisioning complete (App + Endpoints + DIDs).');
    } catch (err) {
      console.warn('[Vobiz] Auto-provisioning skipped:', err instanceof Error ? err.message : err);
    }
  }
}

export class UnconfiguredTelephonyProvider implements TelephonyProvider {
  readonly mode = 'unconfigured' as const;

  private fail(): never {
    throw new Error('VOBIZ credentials (VOBIZ_AUTH_ID and VOBIZ_AUTH_TOKEN) are not configured.');
  }

  async placeCall(): Promise<TelephonyCallRecord> {
    return this.fail();
  }
  async hangup(): Promise<void> {}
  async hold(): Promise<void> {}
  async transfer(): Promise<void> {
    return this.fail();
  }
  async sendDigits(): Promise<void> {
    return this.fail();
  }
  async getRecording(): Promise<{ url?: string; ready: boolean }> {
    return { ready: false };
  }
  async listCalls(): Promise<TelephonyCallRecord[]> {
    return telephonyStore.calls;
  }
  async createEndpoint(): Promise<SipEndpoint> {
    return this.fail();
  }
  async deleteEndpoint(): Promise<void> {
    return this.fail();
  }
  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    return { ok: false, message: 'VOBIZ_AUTH_ID and VOBIZ_AUTH_TOKEN are missing in environment.', latencyMs: 0 };
  }
  async syncCdrs(): Promise<{ synced: number; updated: number }> {
    return { synced: 0, updated: 0 };
  }
  async supervisorControl(): Promise<void> {}
  async getAccountBalance(): Promise<AccountBalanceDetails> {
    return {
      balanceInr: 0,
      availableBalance: 0,
      reservedFunds: 0,
      promotionalBalance: 0,
      currency: 'INR',
      lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
      status: 'unconfigured',
    };
  }
  async getTransactions(): Promise<VobizTransaction[]> {
    return [];
  }
  async getPurchasedNumbers(): Promise<Array<{ number: string; alias?: string; region?: string; active: boolean }>> {
    return [];
  }
  async setupApplication(): Promise<{ applicationId: string; message: string }> {
    return this.fail();
  }
}

export function createTelephonyProvider(io?: SocketIOServer): TelephonyProvider {
  if (process.env.VOBIZ_AUTH_ID && process.env.VOBIZ_AUTH_TOKEN) {
    return new VobizProvider(io);
  }
  return new UnconfiguredTelephonyProvider();
}
