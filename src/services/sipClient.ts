import { Registerer, RegistererState, UserAgent } from 'sip.js';

let activeUa: UserAgent | null = null;
let activeRegisterer: Registerer | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let activeLocalStream: MediaStream | null = null;

export async function acquireSelectedMicStream(deviceId?: string): Promise<MediaStream | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  stopLocalMediaStream();
  try {
    const constraints: MediaStreamConstraints = {
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    };
    activeLocalStream = await navigator.mediaDevices.getUserMedia(constraints);
    return activeLocalStream;
  } catch {
    // Fallback to default audio input if saved device was unplugged (OverconstrainedError)
    try {
      activeLocalStream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
}

export async function startSipRegistration(params: {
  wssUrl: string;
  sipUri: string;
  username: string;
  password: string;
  onState: (state: 'registering' | 'registered' | 'error', error?: string) => void;
}): Promise<void> {
  stopSipRegistration();
  const uri = UserAgent.makeURI(params.sipUri);
  if (!uri) {
    params.onState('error', 'Invalid SIP URI');
    return;
  }

  let backoffMs = 2000;

  const connect = async () => {
    try {
      params.onState('registering');
      const ua = new UserAgent({
        uri,
        authorizationUsername: params.username,
        authorizationPassword: params.password,
        transportOptions: {
          server: params.wssUrl,
        },
      });
      activeUa = ua;
      await ua.start();
      const registerer = new Registerer(ua);
      activeRegisterer = registerer;

      registerer.stateChange.addListener((st) => {
        if (st === RegistererState.Registered) {
          backoffMs = 2000;
          params.onState('registered');
        } else if (st === RegistererState.Terminated || st === RegistererState.Unregistered) {
          params.onState('error', 'SIP registration dropped — reconnecting...');
          reconnectTimer = setTimeout(() => {
            backoffMs = Math.min(30000, backoffMs * 2);
            void connect();
          }, backoffMs);
        }
      });

      await registerer.register();
    } catch (err) {
      params.onState('error', err instanceof Error ? err.message : 'SIP WSS connection failed');
      reconnectTimer = setTimeout(() => {
        backoffMs = Math.min(30000, backoffMs * 2);
        void connect();
      }, backoffMs);
    }
  };

  await connect();
}

export function stopSipRegistration(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  try {
    void activeRegisterer?.unregister();
    void activeUa?.stop();
  } catch {
    // ignore cleanup errors
  }
  stopLocalMediaStream();
  activeRegisterer = null;
  activeUa = null;
}

export function playRingtoneBeep(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 520;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      void ctx.close();
    }, 350);
  } catch {
    // Autoplay policy may block audio before user gesture
  }
}
