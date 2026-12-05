import { Server as SocketIOServer } from 'socket.io';
import { encryptSecret } from './crypto.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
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

export interface TelephonyProvider {
  readonly mode: TelephonyProviderMode;
  placeCall(input: PlaceCallInput): Promise<TelephonyCallRecord>;
  hangup(callUuid: string): Promise<void>;
  hold(callUuid: string, onHold: boolean): Promise<void>;
  transfer(callUuid: string, target: string, mode: 'blind' | 'attended'): Promise<void>;
  sendDigits(callUuid: string, digits: string): Promise<void>;
  getRecording(callUuid: string): Promise<{ url?: string; ready: boolean }>;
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
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
    );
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
        if (row.total_amount !== undefined && !Number.isNaN(Number(row.total_amount))) {
          existing.costInr = Number(Number(row.total_amount).toFixed(2));
        }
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
          per_page?: number;
          page?: number;
          meta?: { next?: string | null };
          items?: Array<{
            number?: string;
            e164?: string;
            phone_number?: string;
            did?: string;
            alias?: string;
            region?: string;
            status?: string;
            active?: boolean;
          }>;
          objects?: Array<{
            number?: string;
            e164?: string;
            phone_number?: string;
            did?: string;
            alias?: string;
            region?: string;
            status?: string;
            active?: boolean;
          }>;
          numbers?: Array<{
            number?: string;
            e164?: string;
            phone_number?: string;
            did?: string;
            alias?: string;
            region?: string;
            status?: string;
            active?: boolean;
          }>;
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
      // Fallback to env & stored numbers if VOBIZ Number API is unreachable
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
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === callUuid || c.vobizCallUuid === callUuid,
    );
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

  async getAccountBalance(currency = 'INR'): Promise<AccountBalanceDetails> {
    return {
      balanceInr: telephonyStore.walletBalanceInr,
      availableBalance: telephonyStore.walletBalanceInr,
      reservedFunds: 0,
      promotionalBalance: 0,
      currency,
      lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
      status: 'active',
      accountName: 'Mock Vobiz Prepaid',
    };
  }

  async getTransactions(): Promise<VobizTransaction[]> {
    return telephonyStore.calls
      .filter((c) => c.costInr > 0)
      .slice(0, 50)
      .map((c) => ({
        id: `tx-${c.id}`,
        type: 'debit',
        amount: c.costInr,
        currency: 'INR',
        description: `Voice call to ${c.maskedTo} (${c.durationSec}s)`,
        reference: `cdr:${c.callUuid}`,
        referenceType: 'cdr',
        status: 'completed',
        createdAt: c.endedAt || c.startedAt,
      }));
  }

  async getPurchasedNumbers(): Promise<Array<{ number: string; alias?: string; region?: string; active: boolean }>> {
    const nums = new Set<string>(['+917965862088', '+918064272029', '+918064272030', '+918064272031', '+918064272032', '+918064272033']);
    const envNum = process.env.VOBIZ_CALLER_ID ? normalizeToE164(process.env.VOBIZ_CALLER_ID) : null;
    if (envNum) nums.add(envNum);
    telephonyStore.numbers.forEach((n) => {
      const norm = normalizeToE164(n.number);
      if (norm) nums.add(norm);
    });
    return Array.from(nums).map((number) => ({ number, active: true }));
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
