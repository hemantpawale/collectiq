import { Registerer, RegistererState, UserAgent } from 'sip.js';

let activeUa: UserAgent | null = null;
let activeRegisterer: Registerer | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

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
