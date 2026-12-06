import Vobiz, { Client } from 'vobiz-webrtc-sdk';

let vobizInstance: Vobiz | null = null;
let vobizClient: Client | null = null;
let activeLocalStream: MediaStream | null = null;
let regTimeoutTimer: ReturnType<typeof setTimeout> | null = null;

function clearRegTimeout(): void {
  if (regTimeoutTimer) {
    clearTimeout(regTimeoutTimer);
    regTimeoutTimer = null;
  }
}

export interface SipCallbacks {
  onState: (state: 'unregistered' | 'registering' | 'registered' | 'error', error?: string) => void;
  onIncomingCall?: (info: { callUuid: string; callerId?: string; callerName?: string }) => void;
  onCallRinging?: (info?: { callUuid?: string }) => void;
  onCallConnected?: (info?: { callUuid?: string }) => void;
  onCallTerminated?: (info?: { callUuid?: string; reason?: string }) => void;
  onCallFailed?: (reason?: string) => void;
}

export async function acquireSelectedMicStream(deviceId?: string): Promise<MediaStream | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  stopLocalMediaStream();
  try {
    const constraints: MediaStreamConstraints = {
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    };
    activeLocalStream = await navigator.mediaDevices.getUserMedia(constraints);
    return activeLocalStream;
  } catch {
    try {
      activeLocalStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      return activeLocalStream;
    } catch {
      return null;
    }
  }
}

export function stopLocalMediaStream(): void {
  if (activeLocalStream) {
    activeLocalStream.getTracks().forEach((t) => t.stop());
    activeLocalStream = null;
  }
}

export async function applyAudioOutputDevice(
  audioEl: HTMLAudioElement | null,
  deviceId?: string,
): Promise<void> {
  if (!audioEl) return;
  const sinkCapable = audioEl as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof sinkCapable.setSinkId === 'function') {
    try {
      await sinkCapable.setSinkId(deviceId || 'default');
    } catch {
      // Safe fallback if browser blocks or does not support selected sinkId
    }
  }
  if (vobizClient && deviceId) {
    try {
      vobizClient.audio?.speakerDevices?.set?.(deviceId);
    } catch {
      // ignore if audio device API unavailable
    }
  }
}

export function setVobizMicDevice(deviceId?: string): void {
  if (!vobizClient || !deviceId) return;
  try {
    vobizClient.audio?.microphoneDevices?.set?.(deviceId);
  } catch {
    // ignore device switch error
  }
}

export function startSipRegistration(params: {
  username: string;
  password: string;
} & SipCallbacks): void {
  stopSipRegistration();

  if (!params.username || !params.password) {
    params.onState('error', 'No VOBIZ SIP endpoint configured for this user');
    return;
  }

  try {
    params.onState('registering');
    const sdk = new Vobiz({
      codecs: ['OPUS', 'PCMU'],
      useVobizStunServer: true,
      useDefaultAudioDevice: false,
      permOnClick: true,
      enableTracking: false,
      allowMultipleIncomingCalls: false,
      audioConstraints: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      debug: 'ERROR',
    });

    vobizInstance = sdk;
    vobizClient = sdk.client;

    vobizClient.setRingTone(true);
    vobizClient.setRingToneBack(true);
    for (const d of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '#']) {
      vobizClient.setDtmfTone(d, false);
    }

    // Enforce 15s SIP registration timeout so widget never gets stuck in yellow "Connecting"
    regTimeoutTimer = setTimeout(() => {
      if (!vobizClient?.isRegistered?.()) {
        params.onState(
          'error',
          'SIP registration timed out after 15s (check WSS registrar.vobiz.ai:5063, endpoint credentials, or microphone access)',
        );
      }
    }, 15000);

    vobizClient.on('onLogin', () => {
      clearRegTimeout();
      params.onState('registered');
    });

    vobizClient.on('onLoginFailed', (reason: unknown) => {
      clearRegTimeout();
      const msg = typeof reason === 'string' ? reason : 'SIP login rejected by VOBIZ registrar';
      params.onState('error', msg);
    });

    vobizClient.on('onLogout', () => {
      clearRegTimeout();
      params.onState('unregistered');
    });

    vobizClient.on('onPermissionDenied', () => {
      clearRegTimeout();
      params.onState('error', 'Microphone permission denied');
    });

    vobizClient.on('onIncomingCall', (_callerName: string, _extraHeaders: Record<string, string>, callInfo: { callUUID?: string; src?: string; callerName?: string }) => {
      params.onIncomingCall?.({
        callUuid: callInfo?.callUUID || vobizClient?.getCallUUID() || `inc-${Date.now()}`,
        callerId: callInfo?.src,
        callerName: callInfo?.callerName || _callerName,
      });
    });

    vobizClient.on('onCallRemoteRinging', (callInfo?: { callUUID?: string }) => {
      params.onCallRinging?.({ callUuid: callInfo?.callUUID || vobizClient?.getCallUUID?.() || undefined });
    });

    vobizClient.on('onCallConnected', (callInfo?: { callUUID?: string }) => {
      params.onCallConnected?.({ callUuid: callInfo?.callUUID || vobizClient?.getCallUUID?.() || undefined });
    });

    vobizClient.on('onCallTerminated', (_evt: unknown, callInfo?: { callUUID?: string; reason?: string }) => {
      params.onCallTerminated?.({
        callUuid: callInfo?.callUUID || vobizClient?.getCallUUID?.() || undefined,
        reason: typeof callInfo?.reason === 'string' ? callInfo.reason : undefined,
      });
    });

    vobizClient.on('onCallFailed', (reason: unknown) => {
      const msg = typeof reason === 'string' ? reason : 'Call failed';
      params.onCallFailed?.(msg);
    });

    vobizClient.login(params.username, params.password);
  } catch (err) {
    params.onState('error', err instanceof Error ? err.message : 'VOBIZ WebRTC init failed');
  }
}

export function stopSipRegistration(): void {
  clearRegTimeout();
  try {
    vobizClient?.logout?.();
  } catch {
    // ignore cleanup error
  }
  stopLocalMediaStream();
  vobizClient = null;
  vobizInstance = null;
}

export function isWebRtcReady(): boolean {
  try {
    return Boolean(vobizClient?.isRegistered?.());
  } catch {
    return false;
  }
}

export function placeWebRtcCall(params: {
  to: string;
  callerId: string;
  callRef: string;
  accountId?: string;
}): { started: boolean; vobizCallUuid?: string } {
  if (!vobizClient || !vobizClient.isRegistered()) {
    return { started: false };
  }
  const extraHeaders: Record<string, string> = {
    'X-VH-CallerId': params.callerId,
    'X-VH-CallRef': params.callRef,
  };
  if (params.accountId) {
    extraHeaders['X-VH-AccountId'] = params.accountId;
  }
  const started = vobizClient.call(params.to, extraHeaders);
  const vobizCallUuid = started ? vobizClient.getCallUUID?.() || undefined : undefined;
  return { started, vobizCallUuid };
}

export function answerWebRtcCall(callUuid?: string): boolean {
  if (!vobizClient) return false;
  return vobizClient.answer(callUuid || '', 'reject');
}

export function rejectWebRtcCall(callUuid?: string): boolean {
  if (!vobizClient) return false;
  return vobizClient.reject(callUuid || '');
}

export function hangupWebRtcCall(): boolean {
  if (!vobizClient) return false;
  try {
    return vobizClient.hangup();
  } catch {
    return false;
  }
}

export function muteWebRtcCall(muted: boolean): void {
  if (!vobizClient) return;
  if (muted) vobizClient.mute();
  else vobizClient.unmute();
}

export function holdWebRtcCall(onHold: boolean): void {
  if (!vobizClient) return;
  if (onHold) vobizClient.hold();
  else vobizClient.unhold();
}

export function sendWebRtcDtmf(digit: string): void {
  vobizClient?.sendDtmf(digit);
}

export function getVobizDebugInstance(): Vobiz | null {
  return vobizInstance;
}
