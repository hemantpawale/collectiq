import { create } from 'zustand';
import { apiFetch } from '@/services/api';
import {
  answerWebRtcCall,
  hangupWebRtcCall,
  holdWebRtcCall,
  isWebRtcReady,
  muteWebRtcCall,
  placeWebRtcCall,
  rejectWebRtcCall,
  sendWebRtcDtmf,
} from '@/services/sipClient';
import { useUIStore } from './useUIStore';

export interface TelephonyCall {
  id: string;
  callUuid: string;
  internalCallId?: string;
  providerCallId?: string;
  vobizCallUuid?: string;
  sipCallId?: string;
  source?: 'webrtc' | 'softphone' | 'api' | 'inbound';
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
  talkSeconds?: number;
  billsec: number;
  billableSeconds?: number;
  providerConfirmedDuration?: boolean;
  costInr: number;
  recordingUrl?: string;
  recordingDuration?: number;
  recordingFormat?: string;
  recordingStatus?: 'pending' | 'processing' | 'available' | 'failed' | 'not_recorded' | 'none' | 'ready' | 'invalid';
  recordingValidationError?: string;
  lastError?: string;
  recordingReady: boolean;
  hangupCause?: string;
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
  providerMode: 'vobiz' | 'unconfigured';
  sipStatus: 'unregistered' | 'registering' | 'registered' | 'error';
  sipError: string | null;
  micPermission: 'granted' | 'denied' | 'prompt';
  softphoneOpen: boolean;
  dialInFlight: boolean;
  activeCall: TelephonyCall | null;
  incomingCall: TelephonyCall | null;
  wrapUpCall: TelephonyCall | null;
  deviceSimHandoff: { telUri: string; phone: string; call: TelephonyCall } | null;
  callerId: string;
  assignedMobileNumber: string | null;
  canEditCallerId: boolean;
  dialMode: 'live' | 'test';
  callingMode: 'vobiz' | 'device_sim';
  allowDeviceSimCalling: boolean;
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
    providerMode: 'vobiz' | 'unconfigured';
    numbers: VobizNumberOption[];
    assignedMobileNumber?: string | null;
    canEditCallerId?: boolean;
    dialMode?: 'live' | 'test';
    callingMode?: 'vobiz' | 'device_sim';
    allowDeviceSimCalling?: boolean;
    walletBalanceInr?: number;
    lowWalletWarningInr?: number;
  }) => void;
  setCallingMode: (mode: 'vobiz' | 'device_sim') => Promise<void>;
  setCallerId: (num: string) => void;
  setActiveCall: (call: TelephonyCall | null) => void;
  setIncomingCall: (call: TelephonyCall | null) => void;
  setWrapUpCall: (call: TelephonyCall | null) => void;
  setDeviceSimHandoff: (handoff: { telUri: string; phone: string; call: TelephonyCall } | null) => void;
  setMuted: (m: boolean) => void;
  setOnHold: (h: boolean) => void;
  setCallStatusOverride: (s: TelephonyState['callStatusOverride']) => void;
  dialOutbound: (params: {
    to?: string;
    accountId?: string;
    contactType?: 'primary' | 'alt';
    dncOverrideReason?: string;
  }) => Promise<void>;
  hangupActiveCall: () => Promise<void>;
  answerIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
}

function normalizePhoneToE164(raw: string): string | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned || /[a-zA-Z]/.test(cleaned)) return null;
  const digits = cleaned.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits)) return null;
  if (digits.length === 10 && /^[1-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[1-9]/.test(digits.slice(1))) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[1-9]/.test(digits.slice(2))) return `+${digits}`;
  if (cleaned.startsWith('+') && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

export const useTelephonyStore = create<TelephonyState>((set, get) => ({
  providerMode: 'vobiz',
  sipStatus: 'unregistered',
  sipError: null,
  micPermission: 'prompt',
  softphoneOpen: false,
  dialInFlight: false,
  activeCall: null,
  incomingCall: null,
  wrapUpCall: null,
  deviceSimHandoff: null,
  callerId: '',
  assignedMobileNumber: null,
  canEditCallerId: true,
  dialMode: 'live',
  callingMode: 'vobiz',
  allowDeviceSimCalling: true,
  numbers: [],
  muted: false,
  onHold: false,
  callStatusOverride: null,
  walletBalanceInr: 525,
  lowWalletWarningInr: 100,

  setSoftphoneOpen: (softphoneOpen) => set({ softphoneOpen }),
  setSipStatus: (sipStatus, sipError = null) => set({ sipStatus, sipError }),
  setMicPermission: (micPermission) => set({ micPermission }),
  setConfig: ({
    providerMode,
    numbers,
    assignedMobileNumber,
    canEditCallerId,
    dialMode,
    callingMode,
    allowDeviceSimCalling,
    walletBalanceInr,
    lowWalletWarningInr,
  }) =>
    set((s) => {
      let savedSelection = '';
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith('solvance_last_caller_id_')) {
            const val = localStorage.getItem(k) || '';
            if (numbers.some((n) => n.number === val)) {
              savedSelection = val;
              break;
            }
          }
        }
      } catch {
        // ignore storage read error
      }
      const stillValid = s.callerId && numbers.some((n) => n.number === s.callerId);
      return {
        providerMode,
        numbers,
        assignedMobileNumber: assignedMobileNumber ?? null,
        canEditCallerId: canEditCallerId ?? true,
        dialMode: dialMode === 'test' ? 'test' : 'live',
        callingMode: callingMode === 'device_sim' ? 'device_sim' : 'vobiz',
        allowDeviceSimCalling: allowDeviceSimCalling !== false,
        callerId: stillValid ? s.callerId : assignedMobileNumber || savedSelection || numbers[0]?.number || '',
        walletBalanceInr: walletBalanceInr ?? s.walletBalanceInr,
        lowWalletWarningInr: lowWalletWarningInr ?? s.lowWalletWarningInr,
      };
    }),
  setCallerId: (callerId) => set({ callerId }),
  setCallingMode: async (mode) => {
    const res = await apiFetch<{ callingMode: 'vobiz' | 'device_sim' }>('/telephony/my-calling-mode', {
      method: 'PATCH',
      body: JSON.stringify({ callingMode: mode }),
    });
    set({ callingMode: res.callingMode });
    useUIStore.getState().addToast({
      title: res.callingMode === 'device_sim' ? 'Device SIM Calling Active' : 'VoBiz WebRTC Active',
      description:
        res.callingMode === 'device_sim'
          ? 'Calls will open your phone/PC native SIM dialer (₹0 VoBiz credits).'
          : 'Calls will route through VoBiz WebRTC & auto-recording.',
      variant: 'success',
    });
  },
  setActiveCall: (activeCall) => set({ activeCall }),
  setIncomingCall: (incomingCall) => set({ incomingCall }),
  setWrapUpCall: (wrapUpCall) => set({ wrapUpCall }),
  setDeviceSimHandoff: (deviceSimHandoff) => set({ deviceSimHandoff }),
  setMuted: (muted) => {
    muteWebRtcCall(muted);
    set({ muted });
  },
  setOnHold: (onHold) => {
    holdWebRtcCall(onHold);
    set({ onHold });
  },
  setCallStatusOverride: (callStatusOverride) => set({ callStatusOverride }),

  dialOutbound: async ({ to, accountId, contactType = 'primary', dncOverrideReason }) => {
    const { callerId, assignedMobileNumber, sipStatus, sipError, dialInFlight, activeCall, callingMode } = get();
    if (dialInFlight || activeCall) {
      return;
    }

    if (callingMode === 'device_sim') {
      set({ dialInFlight: true });
      try {
        const res = await apiFetch<{ call: TelephonyCall; telUri: string }>('/telephony/calls/device-sim-log', {
          method: 'POST',
          body: JSON.stringify({
            ...(accountId ? { accountId, contactType } : { to }),
          }),
        });
        const isMobileBrowser =
          typeof window !== 'undefined' &&
          (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768);
        if (isMobileBrowser && res.telUri) {
          window.location.href = res.telUri;
          set({
            wrapUpCall: res.call,
            softphoneOpen: true,
            callStatusOverride: 'Wrap-up',
          });
        } else {
          set({
            deviceSimHandoff: {
              telUri: res.telUri,
              phone: res.call.to,
              call: res.call,
            },
            softphoneOpen: true,
          });
        }
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start Device SIM call';
        useUIStore.getState().addToast({ title: 'Device SIM Call Blocked', description: msg, variant: 'error' });
        set({ softphoneOpen: true });
        throw err;
      } finally {
        set({ dialInFlight: false });
      }
    }

    const isMaskedDisplay =
      !to || /[X•*]/i.test(String(to)) || String(to).trim().toUpperCase() === 'HIDDEN';

    // Server-mediated click-to-call when dialing an account with masked phone or without local WebRTC
    if (accountId && (isMaskedDisplay || !isWebRtcReady())) {
      set({ dialInFlight: true });
      try {
        const res = await apiFetch<{ call: TelephonyCall }>('/telephony/calls/dial-account', {
          method: 'POST',
          body: JSON.stringify({
            accountId,
            contactType,
            ...(dncOverrideReason ? { dncOverrideReason } : {}),
          }),
        });
        set({
          activeCall: res.call,
          softphoneOpen: true,
          muted: false,
          onHold: false,
          callStatusOverride: 'On Call',
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to place call';
        useUIStore.getState().addToast({ title: 'Call blocked', description: msg, variant: 'error' });
        set({ softphoneOpen: true });
        throw err;
      } finally {
        set({ dialInFlight: false });
      }
    }

    const normFrom = normalizePhoneToE164(callerId || assignedMobileNumber || '');
    if (!normFrom) {
      const msg = 'Please select a valid VOBIZ Caller ID in the dropdown before placing a call.';
      useUIStore.getState().addToast({ title: 'Caller ID Required', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }
    const trimmedDigits = String(to || '').replace(/\D/g, '');
    if (trimmedDigits.length > 0 && trimmedDigits.length <= 6) {
      const msg = `Cannot dial short or emergency code (${trimmedDigits}). Enter a full 10-digit or E.164 phone number.`;
      useUIStore.getState().addToast({ title: 'Restricted Number', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }
    const normTo = normalizePhoneToE164(to || '');
    if (!normTo) {
      const msg = 'Enter a valid 10-digit Indian mobile/landline, 0-prefix, or +91 E.164 number.';
      useUIStore.getState().addToast({ title: 'Invalid Number', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }

    if (!isWebRtcReady() || sipStatus !== 'registered') {
      const msg =
        sipError ||
        'Browser softphone is not registered on VOBIZ WSS (registrar.vobiz.ai:5063). Open Telephony Settings → Call Doctor to verify your SIP endpoint.';
      useUIStore.getState().addToast({ title: 'Softphone Not Connected', description: msg, variant: 'error' });
      set({ softphoneOpen: true });
      throw new Error(msg);
    }

    set({ dialInFlight: true });
    const callRef = `webrtc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const res = await apiFetch<{ call: TelephonyCall }>('/telephony/calls/webrtc-session', {
        method: 'POST',
        body: JSON.stringify({
          action: 'start',
          callUuid: callRef,
          from: normFrom,
          to: normTo,
          accountId,
          ...(dncOverrideReason ? { dncOverrideReason } : {}),
        }),
      });

      const placed = placeWebRtcCall({
        to: normTo,
        callerId: normFrom,
        callRef,
        accountId,
      });
      if (!placed.started) {
        await apiFetch('/telephony/calls/webrtc-session', {
          method: 'POST',
          body: JSON.stringify({
            action: 'failed',
            callUuid: callRef,
            statusReason: 'WebRTC client failed to send INVITE',
          }),
        }).catch(() => undefined);
        throw new Error('Failed to start browser WebRTC call.');
      }

      if (placed.vobizCallUuid) {
        void apiFetch('/telephony/calls/webrtc-session', {
          method: 'POST',
          body: JSON.stringify({
            action: 'ringing',
            callUuid: callRef,
            vobizCallUuid: placed.vobizCallUuid,
          }),
        }).catch(() => undefined);
      }

      set({
        activeCall: placed.vobizCallUuid
          ? { ...res.call, vobizCallUuid: placed.vobizCallUuid, providerCallId: placed.vobizCallUuid }
          : res.call,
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
    } finally {
      set({ dialInFlight: false });
    }
  },

  hangupActiveCall: async () => {
    const { activeCall } = get();
    if (!activeCall) return;
    hangupWebRtcCall();
    let finalCall = activeCall;
    try {
      if (activeCall.source === 'webrtc' || activeCall.callUuid.startsWith('webrtc-')) {
        const res = await apiFetch<{ call: TelephonyCall }>('/telephony/calls/webrtc-session', {
          method: 'POST',
          body: JSON.stringify({ action: 'ended', callUuid: activeCall.callUuid }),
        });
        if (res.call) finalCall = res.call;
      } else {
        const res = await apiFetch<{ call: TelephonyCall }>(
          `/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/hangup`,
          { method: 'POST' },
        );
        if (res.call) finalCall = res.call;
      }
    } catch {
      // Transition cleanly even if remote already terminated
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
    answerWebRtcCall(incomingCall.callUuid);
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
    rejectWebRtcCall(incomingCall.callUuid);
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

export { sendWebRtcDtmf };
