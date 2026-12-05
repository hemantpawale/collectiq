import { create } from 'zustand';
import { apiFetch } from '@/services/api';
import { useUIStore } from './useUIStore';

export interface TelephonyCall {
  id: string;
  callUuid: string;
  direction: 'outbound' | 'inbound';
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
  status: string;
  disposition?: string;
  wrapUpNotes?: string;
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec: number;
  billsec: number;
  costInr: number;
  recordingUrl?: string;
  recordingReady: boolean;
  supervisorMode?: string;
  mosScore?: number;
}

export interface VobizNumberOption {
  id: string;
  number: string;
  label: string;
  campaignDefault?: string;
}

interface TelephonyState {
  providerMode: 'mock' | 'vobiz';
  sipStatus: 'unregistered' | 'registering' | 'registered' | 'error';
  sipError: string | null;
  micPermission: 'granted' | 'denied' | 'prompt';
  softphoneOpen: boolean;
  activeCall: TelephonyCall | null;
  incomingCall: TelephonyCall | null;
  wrapUpCall: TelephonyCall | null;
  callerId: string;
  assignedMobileNumber: string | null;
  canEditCallerId: boolean;
  numbers: VobizNumberOption[];
  muted: boolean;
  onHold: boolean;
  callStatusOverride: 'Available' | 'On Call' | 'Wrap-up' | null;
  walletBalanceInr: number;
  lowWalletWarningInr: number;
  setSoftphoneOpen: (v: boolean) => void;
  setSipStatus: (s: TelephonyState['sipStatus'], err?: string | null) => void;
  setMicPermission: (p: TelephonyState['micPermission']) => void;
  setConfig: (cfg: {
    providerMode: 'mock' | 'vobiz';
    numbers: VobizNumberOption[];
    assignedMobileNumber?: string | null;
    canEditCallerId?: boolean;
    walletBalanceInr?: number;
    lowWalletWarningInr?: number;
  }) => void;
  setCallerId: (num: string) => void;
  setActiveCall: (call: TelephonyCall | null) => void;
  setIncomingCall: (call: TelephonyCall | null) => void;
  setWrapUpCall: (call: TelephonyCall | null) => void;
  setMuted: (m: boolean) => void;
  setOnHold: (h: boolean) => void;
  setCallStatusOverride: (s: TelephonyState['callStatusOverride']) => void;
  dialOutbound: (params: { to: string; accountId?: string }) => Promise<void>;
  hangupActiveCall: () => Promise<void>;
  answerIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
}

function normalizePhoneToE164(raw: string): string | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (cleaned.startsWith('+') && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

export const useTelephonyStore = create<TelephonyState>((set, get) => ({
  providerMode: 'mock',
  sipStatus: 'registered',
  sipError: null,
  micPermission: 'granted',
  softphoneOpen: false,
  activeCall: null,
  incomingCall: null,
  wrapUpCall: null,
  callerId: '',
  assignedMobileNumber: null,
  canEditCallerId: true,
  numbers: [],
  muted: false,
  onHold: false,
  callStatusOverride: null,
  walletBalanceInr: 525,
  lowWalletWarningInr: 100,

  setSoftphoneOpen: (softphoneOpen) => set({ softphoneOpen }),
  setSipStatus: (sipStatus, sipError = null) => set({ sipStatus, sipError }),
  setMicPermission: (micPermission) => set({ micPermission }),
  setConfig: ({ providerMode, numbers, assignedMobileNumber, canEditCallerId, walletBalanceInr, lowWalletWarningInr }) =>
    set((s) => {
      const stillValid = s.callerId && numbers.some((n) => n.number === s.callerId);
      return {
        providerMode,
        numbers,
        assignedMobileNumber: assignedMobileNumber ?? null,
        canEditCallerId: canEditCallerId ?? true,
        callerId: stillValid ? s.callerId : assignedMobileNumber || numbers[0]?.number || '',
        walletBalanceInr: walletBalanceInr ?? s.walletBalanceInr,
        lowWalletWarningInr: lowWalletWarningInr ?? s.lowWalletWarningInr,
      };
    }),
  setCallerId: (callerId) => set({ callerId }),
  setActiveCall: (activeCall) => set({ activeCall }),
  setIncomingCall: (incomingCall) => set({ incomingCall }),
  setWrapUpCall: (wrapUpCall) => set({ wrapUpCall }),
  setMuted: (muted) => set({ muted }),
  setOnHold: (onHold) => set({ onHold }),
  setCallStatusOverride: (callStatusOverride) => set({ callStatusOverride }),

  dialOutbound: async ({ to, accountId }) => {
    const { callerId, assignedMobileNumber, sipStatus, micPermission } = get();
    const normFrom = normalizePhoneToE164(callerId || assignedMobileNumber || '');
    if (!normFrom) {
      const msg = 'Please select a valid VOBIZ Caller ID in the dropdown before placing a call.';
      useUIStore.getState().addToast({ title: 'Caller ID Required', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }
    const normTo = normalizePhoneToE164(to);
    if (!normTo) {
      const msg = 'Enter a valid 10-digit or E.164 destination phone number.';
      useUIStore.getState().addToast({ title: 'Invalid Number', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }
    try {
      const res = await apiFetch<{ call: TelephonyCall }>('/telephony/calls/outbound', {
        method: 'POST',
        body: JSON.stringify({
          to: normTo,
          from: normFrom,
          callerId: normFrom,
          source: 'softphone',
          accountId,
          sipRegistered: sipStatus === 'registered',
          micGranted: micPermission !== 'denied',
        }),
      });
      set({
        activeCall: res.call,
        softphoneOpen: true,
        muted: false,
        onHold: false,
        callStatusOverride: 'On Call',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to place call';
      useUIStore.getState().addToast({ title: 'Call blocked', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw err;
    }
  },

  hangupActiveCall: async () => {
    const { activeCall } = get();
    if (!activeCall) return;
    let finalCall = activeCall;
    try {
      const res = await apiFetch<{ call: TelephonyCall }>(
        `/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/hangup`,
        { method: 'POST' },
      );
      if (res.call) finalCall = res.call;
    } catch {
      // Even if remote call already ended or server restarted, transition to wrap-up cleanly
    } finally {
      set({
        activeCall: null,
        wrapUpCall: finalCall,
        muted: false,
        onHold: false,
        callStatusOverride: 'Wrap-up',
      });
    }
  },

  answerIncomingCall: async () => {
    const { incomingCall } = get();
    if (!incomingCall) return;
    const res = await apiFetch<{ call: TelephonyCall }>(
      `/telephony/calls/${encodeURIComponent(incomingCall.callUuid)}/answer`,
      { method: 'POST' },
    );
    set({
      incomingCall: null,
      activeCall: res.call,
      softphoneOpen: true,
      callStatusOverride: 'On Call',
    });
  },

  rejectIncomingCall: async () => {
    const { incomingCall } = get();
    if (!incomingCall) return;
    await apiFetch(`/telephony/calls/${encodeURIComponent(incomingCall.callUuid)}/reject`, {
      method: 'POST',
    });
    set({ incomingCall: null, callStatusOverride: null });
    useUIStore.getState().addToast({
      title: 'Missed call logged',
      description: 'Callback task created automatically.',
      variant: 'warning',
    });
  },
}));
