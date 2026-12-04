import { Server as SocketIOServer } from 'socket.io';
import { encryptSecret } from './crypto.ts';
import { maskPhoneNumber } from './phone.ts';
import { telephonyStore } from './store.ts';
import { SipEndpoint, TelephonyCallRecord, TelephonyProviderMode } from './types.ts';

export interface PlaceCallInput {
  from: string;
  to: string;
  answerUrl: string;
  hangupUrl: string;
  accountId?: string;
  accountNumber?: string;
  customerName?: string;
  overdueAmount?: number;
  agentId?: string;
  agentName?: string;
  campaign?: string;
}

export interface TelephonyProvider {
  readonly mode: TelephonyProviderMode;
  placeCall(input: PlaceCallInput): Promise<TelephonyCallRecord>;
  hangup(callUuid: string): Promise<void>;
  hold(callUuid: string, onHold: boolean): Promise<void>;
  transfer(callUuid: string, target: string, mode: 'blind' | 'attended'): Promise<void>;
  sendDigits(callUuid: string, digits: string): Promise<void>;
  getRecording(callUuid: string): Promise<{ url?: string; ready: boolean }>;
  listCalls(): Promise<TelephonyCallRecord[]>;
  createEndpoint(username: string, password: string, agentId: string, agentName: string): Promise<SipEndpoint>;
  deleteEndpoint(endpointId: string): Promise<void>;
  testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }>;
  syncCdrs(): Promise<{ synced: number; updated: number }>;
  supervisorControl(
    callUuid: string,
    mode: 'listen' | 'whisper' | 'barge' | 'force-end',
  ): Promise<void>;
  getAccountBalance(): Promise<{ balanceInr: number; accountName?: string }>;
  setupApplication(answerUrl: string, hangupUrl: string): Promise<{ applicationId: string; message: string }>;
}

export class VobizProvider implements TelephonyProvider {
  readonly mode = 'vobiz' as const;
  private baseUrl = 'https://api.vobiz.ai';
  private authId = (process.env.VOBIZ_AUTH_ID || '').trim();
  private authToken = (process.env.VOBIZ_AUTH_TOKEN || '').trim();
  private io?: SocketIOServer;

  constructor(io?: SocketIOServer) {
    this.io = io;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.authId || !this.authToken) {
      throw new Error('VOBIZ_AUTH_ID and VOBIZ_AUTH_TOKEN are required when TELEPHONY_PROVIDER=vobiz');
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
        }),
      },
    );

    const callUuid = data.call_uuid || data.request_uuid || `vbz-${Date.now()}`;
    const record: TelephonyCallRecord = {
      id: `tcall-${Date.now()}`,
      callUuid,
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
      status: 'ringing',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      billsec: 0,
      costInr: 0,
      recordingReady: false,
    };
    telephonyStore.calls.unshift(record);
    this.io?.emit('call:updated', record);
    return record;
  }

  async hangup(callUuid: string): Promise<void> {
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
    );
    const uuidsToTerminate = Array.from(
      new Set([callUuid, call?.vobizCallUuid, call?.callUuid].filter((u): u is string => Boolean(u))),
    );
    for (const id of uuidsToTerminate) {
      try {
        await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(id)}/`, {
          method: 'DELETE',
        });
      } catch {
        // Call may already have disconnected on Vobiz; still clear local state cleanly
      }
    }
    if (call) {
      call.status = 'completed';
      call.endedAt = new Date().toISOString();
      if (call.answeredAt) {
        call.durationSec = Math.max(1, Math.round((Date.now() - Date.parse(call.answeredAt)) / 1000));
        call.billsec = call.durationSec;
      }
      call.recordingReady = true;
      if (!call.recordingUrl) {
        call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
      }
      this.io?.emit('call:ended', call);
    }
  }

  async hold(callUuid: string, onHold: boolean): Promise<void> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (call) {
      call.status = onHold ? 'on-hold' : 'in-progress';
      this.io?.emit('call:updated', call);
    }
  }

  async transfer(callUuid: string, target: string, _mode: 'blind' | 'attended'): Promise<void> {
    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    await this.request(`/api/v1/Account/${this.authId}/Call/${encodeURIComponent(callUuid)}/`, {
      method: 'POST',
      body: JSON.stringify({
        legs: 'aleg',
        aleg_url: `${publicBase}/webhooks/vobiz/answer?transferTo=${encodeURIComponent(target)}`,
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

  async getRecording(callUuid: string): Promise<{ url?: string; ready: boolean }> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    return { url: call?.recordingUrl, ready: Boolean(call?.recordingReady) };
  }

  async listCalls(): Promise<TelephonyCallRecord[]> {
    return telephonyStore.calls;
  }

  async createEndpoint(
    username: string,
    password: string,
    agentId: string,
    agentName: string,
  ): Promise<SipEndpoint> {
    const res = await this.request<{ endpoint_id?: string; sip_uri?: string }>(
      `/api/v1/Account/${this.authId}/Endpoint/`,
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      },
    );
    const ep: SipEndpoint = {
      id: `ep-${Date.now()}`,
      endpointId: res.endpoint_id || `vbz-ep-${Date.now()}`,
      username,
      password: encryptSecret(password),
      sipUri: res.sip_uri || `sip:${username}@registrar.vobiz.ai`,
      agentId,
      agentName,
      registered: false,
      lastRegisteredAt: new Date().toISOString(),
    };
    telephonyStore.endpoints.push(ep);
    return ep;
  }

  async deleteEndpoint(endpointId: string): Promise<void> {
    await this.request(`/api/v1/Account/${this.authId}/Endpoint/${encodeURIComponent(endpointId)}/`, {
      method: 'DELETE',
    });
    const idx = telephonyStore.endpoints.findIndex((e) => e.endpointId === endpointId || e.id === endpointId);
    if (idx !== -1) telephonyStore.endpoints.splice(idx, 1);
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.request(`/api/v1/Account/${this.authId}/`);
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
    const data = await this.request<{ objects?: Array<{ call_uuid: string; bill_duration?: number; total_amount?: string }> }>(
      `/api/v1/Account/${this.authId}/Call/?limit=20`,
    );
    const rows = data.objects || [];
    let updated = 0;
    for (const row of rows) {
      const existing = telephonyStore.calls.find((c) => c.callUuid === row.call_uuid);
      if (existing && typeof row.bill_duration === 'number') {
        existing.billsec = row.bill_duration;
        existing.durationSec = row.bill_duration;
        updated += 1;
      }
    }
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
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (call) {
      call.supervisorMode = mode;
      this.io?.emit('call:updated', call);
    }
  }

  async getAccountBalance(): Promise<{ balanceInr: number; accountName?: string }> {
    const data = await this.request<{ cash_credits?: string | number; balance?: string | number; name?: string }>(
      `/api/v1/Account/${this.authId}/`,
    );
    const parsed = Number(data.cash_credits ?? data.balance ?? telephonyStore.walletBalanceInr);
    if (!Number.isNaN(parsed)) {
      telephonyStore.walletBalanceInr = parsed;
    }
    return { balanceInr: telephonyStore.walletBalanceInr, accountName: data.name };
  }

  async setupApplication(answerUrl: string, hangupUrl: string): Promise<{ applicationId: string; message: string }> {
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
    if (data.app_id) telephonyStore.applicationId = data.app_id;
    return {
      applicationId: telephonyStore.applicationId,
      message: 'Vobiz Application configured. Attach your purchased DID to this app in console.vobiz.ai.',
    };
  }
}

export class MockProvider implements TelephonyProvider {
  readonly mode = 'mock' as const;
  private io?: SocketIOServer;

  constructor(io?: SocketIOServer) {
    this.io = io;
  }

  async placeCall(input: PlaceCallInput): Promise<TelephonyCallRecord> {
    telephonyStore.apiRequestsCount += 1;
    const callUuid = `mock-uuid-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const record: TelephonyCallRecord = {
      id: `tcall-${Date.now()}`,
      callUuid,
      direction: 'outbound',
      from: input.from,
      to: input.to,
      maskedFrom: input.from,
      maskedTo: maskPhoneNumber(input.to),
      accountId: input.accountId,
      accountNumber: input.accountNumber,
      customerName: input.customerName || 'Dialed Customer',
      overdueAmount: input.overdueAmount,
      agentId: input.agentId,
      agentName: input.agentName,
      campaign: input.campaign,
      status: 'ringing',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      billsec: 0,
      costInr: 0,
      recordingReady: false,
      conferenceRoom: `conf-${callUuid}`,
      supervisorMode: 'none',
    };
    telephonyStore.calls.unshift(record);
    this.io?.emit('call:updated', record);

    // Simulate customer answering after 1.5s in mock mode
    setTimeout(() => {
      const current = telephonyStore.calls.find((c) => c.callUuid === callUuid);
      if (current && current.status === 'ringing') {
        current.status = 'in-progress';
        current.answeredAt = new Date().toISOString();
        this.io?.emit('call:updated', current);
      }
    }, 1500);

    return record;
  }

  async hangup(callUuid: string): Promise<void> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (!call) return;
    const endedAt = new Date();
    const startMs = call.answeredAt ? Date.parse(call.answeredAt) : Date.parse(call.startedAt);
    const dur = Math.max(1, Math.round((endedAt.getTime() - startMs) / 1000));
    call.status = 'completed';
    call.endedAt = endedAt.toISOString();
    call.durationSec = dur;
    call.billsec = dur;
    call.costInr = Number(((dur / 60) * 0.45).toFixed(2));
    call.hangupCause = 'NORMAL_CLEARING';
    call.mosScore = 4.4;
    this.io?.emit('call:ended', call);

    // Recording is compulsory for all calls
    telephonyStore.compliance.recordingEnabled = true;
    setTimeout(() => {
      call.recordingReady = true;
      call.recordingUrl = `/api/telephony/recordings/${call.callUuid}/stream`;
      this.io?.emit('call:recording_ready', {
        callUuid: call.callUuid,
        recordingUrl: call.recordingUrl,
      });
    }, 600);
  }

  async hold(callUuid: string, onHold: boolean): Promise<void> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (call && (call.status === 'in-progress' || call.status === 'on-hold')) {
      call.status = onHold ? 'on-hold' : 'in-progress';
      this.io?.emit('call:updated', call);
    }
  }

  async transfer(callUuid: string, target: string, mode: 'blind' | 'attended'): Promise<void> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (!call) return;
    call.wrapUpNotes = `${call.wrapUpNotes ? `${call.wrapUpNotes} | ` : ''}Transferred (${mode}) to ${target}`;
    if (mode === 'blind') {
      await this.hangup(callUuid);
    } else {
      this.io?.emit('call:updated', call);
    }
  }

  async sendDigits(_callUuid: string, _digits: string): Promise<void> {
    // Simulated DTMF tone dispatch
  }

  async getRecording(callUuid: string): Promise<{ url?: string; ready: boolean }> {
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    return { url: call?.recordingUrl, ready: Boolean(call?.recordingReady) };
  }

  async listCalls(): Promise<TelephonyCallRecord[]> {
    return telephonyStore.calls;
  }

  async createEndpoint(
    username: string,
    password: string,
    agentId: string,
    agentName: string,
  ): Promise<SipEndpoint> {
    const ep: SipEndpoint = {
      id: `ep-${Date.now()}`,
      endpointId: `mock-ep-${Date.now()}`,
      username,
      password: encryptSecret(password),
      sipUri: `sip:${username}@registrar.vobiz.ai`,
      agentId,
      agentName,
      registered: true,
      lastRegisteredAt: new Date().toISOString(),
    };
    telephonyStore.endpoints.push(ep);
    return ep;
  }

  async deleteEndpoint(endpointId: string): Promise<void> {
    const idx = telephonyStore.endpoints.findIndex((e) => e.endpointId === endpointId || e.id === endpointId);
    if (idx !== -1) telephonyStore.endpoints.splice(idx, 1);
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    return { ok: true, message: 'MockProvider active (simulated Vobiz cloud)', latencyMs: 12 };
  }

  async syncCdrs(): Promise<{ synced: number; updated: number }> {
    return { synced: telephonyStore.calls.length, updated: 0 };
  }

  async supervisorControl(
    callUuid: string,
    mode: 'listen' | 'whisper' | 'barge' | 'force-end',
  ): Promise<void> {
    if (mode === 'force-end') {
      await this.hangup(callUuid);
      return;
    }
    const call = telephonyStore.calls.find((c) => c.callUuid === callUuid);
    if (call) {
      call.supervisorMode = mode;
      this.io?.emit('call:updated', call);
    }
  }

  async getAccountBalance(): Promise<{ balanceInr: number; accountName?: string }> {
    return { balanceInr: telephonyStore.walletBalanceInr, accountName: 'Mock Vobiz Prepaid' };
  }

  async setupApplication(answerUrl: string, _hangupUrl: string): Promise<{ applicationId: string; message: string }> {
    return {
      applicationId: telephonyStore.applicationId,
      message: `Mock Application linked to ${answerUrl}`,
    };
  }
}

export function createTelephonyProvider(io?: SocketIOServer): TelephonyProvider {
  if (process.env.TELEPHONY_PROVIDER === 'vobiz') {
    return new VobizProvider(io);
  }
  return new MockProvider(io);
}
