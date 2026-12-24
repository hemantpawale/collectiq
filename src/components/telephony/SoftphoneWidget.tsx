import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Grid3X3,
  Lock,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Phone,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  Play,
  QrCode,
  Signal,
  Volume2,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import {
  acquireSelectedMicStream,
  applyAudioOutputDevice,
  sendWebRtcDtmf,
  setVobizMicDevice,
  startSipRegistration,
  stopLocalMediaStream,
  stopSipRegistration,
} from '@/services/sipClient';
import { TelephonyCall, useTelephonyStore, VobizNumberOption } from '@/store/useTelephonyStore';
import { useAppMode } from '@/hooks/useAppMode';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { formatCurrency } from '@/lib/utils';

const DIAL_KEYS: { digit: string; sub?: string }[] = [
  { digit: '1' },
  { digit: '2', sub: 'ABC' },
  { digit: '3', sub: 'DEF' },
  { digit: '4', sub: 'GHI' },
  { digit: '5', sub: 'JKL' },
  { digit: '6', sub: 'MNO' },
  { digit: '7', sub: 'PQRS' },
  { digit: '8', sub: 'TUV' },
  { digit: '9', sub: 'WXYZ' },
  { digit: '*' },
  { digit: '0', sub: '+' },
  { digit: '#' },
];

const MIC_STORAGE_KEY = 'solvance_mic_device_id';
const SPEAKER_STORAGE_KEY = 'solvance_speaker_device_id';

export function SoftphoneWidget() {
  const { isMobileApp } = useAppMode();
  const userId = useAuthStore((s) => s.user?.id || null);
  const authState = useAuthStore((s) => s.authState);
  const isSessionActive =
    Boolean(userId) &&
    (authState === 'authenticated' || authState === 'refreshing' || authState === 'disconnected');
  const addToast = useUIStore((s) => s.addToast);

  const {
    providerMode,
    sipStatus,
    sipError,
    micPermission,
    softphoneOpen,
    dialInFlight,
    activeCall,
    incomingCall,
    wrapUpCall,
    deviceSimHandoff,
    callerId,
    assignedMobileNumber,
    canEditCallerId,
    dialMode,
    callingMode,
    allowDeviceSimCalling,
    numbers,
    muted,
    onHold,
    setSoftphoneOpen,
    setSipStatus,
    setMicPermission,
    setConfig,
    setCallingMode,
    setCallerId,
    setActiveCall,
    setIncomingCall,
    setWrapUpCall,
    setDeviceSimHandoff,
    setMuted,
    setOnHold,
    setCallStatusOverride,
    dialOutbound,
    hangupActiveCall,
    answerIncomingCall,
    rejectIncomingCall,
  } = useTelephonyStore();

  const [dialInput, setDialInput] = useState('');
  const [dialError, setDialError] = useState<string | null>(null);
  const [dncPrompt, setDncPrompt] = useState<{ canOverride: boolean } | null>(null);
  const [dncOverrideReason, setDncOverrideReason] = useState('');
  const [dtmfOpen, setDtmfOpen] = useState(false);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState('');
  const [transferMode, setTransferMode] = useState<'blind' | 'attended'>('blind');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [quickNote, setQuickNote] = useState('');
  const [inputDevices, setInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState(() => localStorage.getItem(MIC_STORAGE_KEY) || '');
  const [selectedSpeaker, setSelectedSpeaker] = useState(
    () => localStorage.getItem(SPEAKER_STORAGE_KEY) || '',
  );
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastEndpointRef = useRef<{ username: string; password: string } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedSim, setCopiedSim] = useState(false);

  useEffect(() => {
    if (!deviceSimHandoff?.telUri) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(deviceSimHandoff.telUri, { width: 168, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [deviceSimHandoff]);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const inputs = devs.filter((d) => d.kind === 'audioinput');
      const outputs = devs.filter((d) => d.kind === 'audiooutput');
      setInputDevices(inputs);
      setOutputDevices(outputs);
      setSelectedMic((prev) => {
        if (prev && inputs.some((d) => d.deviceId === prev)) return prev;
        return inputs[0]?.deviceId || '';
      });
      setSelectedSpeaker((prev) => {
        if (prev && outputs.some((d) => d.deviceId === prev)) return prev;
        return outputs[0]?.deviceId || '';
      });
    } catch {
      // ignore enumeration errors
    }
  }, []);

  // Wrap-up state (disposition starts blank — never defaulted to PTP; remarks optional)
  const [wrapDisp, setWrapDisp] = useState('');
  const [wrapNotes, setWrapNotes] = useState('');
  const [wrapError, setWrapError] = useState<string | null>(null);
  const [wrapNextDate, setWrapNextDate] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  );

  useEffect(() => {
    if (!wrapUpCall) return;
    if (wrapUpCall.disposition) {
      setWrapDisp(wrapUpCall.disposition);
    } else if (wrapUpCall.status === 'busy') {
      setWrapDisp('BUSY');
    } else if (wrapUpCall.status === 'no_answer' || wrapUpCall.status === 'no-answer' || wrapUpCall.status === 'missed') {
      setWrapDisp('NO_ANSWER');
    } else {
      setWrapDisp('');
    }
    setWrapNotes('');
    setWrapError(null);
  }, [wrapUpCall]);

  // Initialize softphone config, vobiz-webrtc-sdk registration & recover active calls on refresh
  useEffect(() => {
    if (!isSessionActive) return;
    let mounted = true;

    const syncWebRtcState = (
      action: 'ringing' | 'connected' | 'ended' | 'failed',
      statusReason?: string,
      vobizCallUuid?: string,
    ) => {
      const current = useTelephonyStore.getState().activeCall;
      if (!current) return;
      void apiFetch<{ call: TelephonyCall }>('/telephony/calls/webrtc-session', {
        method: 'POST',
        body: JSON.stringify({
          action,
          callUuid: current.callUuid,
          ...(vobizCallUuid ? { vobizCallUuid } : {}),
          statusReason,
        }),
      })
        .then((res) => {
          if (!res.call) return;
          if (action === 'ringing' || action === 'connected') {
            setActiveCall(res.call);
          } else {
            setActiveCall(null);
            setWrapUpCall(res.call);
            setCallStatusOverride('Wrap-up');
          }
        })
        .catch(() => undefined);
    };

    const init = async () => {
      try {
        const cfg = await apiFetch<{
          providerMode: 'vobiz' | 'unconfigured';
          wssUrl: string;
          endpoint: { username: string; password: string; sipUri: string } | null;
          numbers: VobizNumberOption[];
          assignedMobileNumber?: string | null;
          canEditCallerId?: boolean;
          dialMode?: 'live' | 'test';
          callingMode?: 'vobiz' | 'device_sim';
          allowDeviceSimCalling?: boolean;
          walletBalanceInr: number;
          compliance: { lowWalletWarningInr: number; dialMode?: 'live' | 'test' };
        }>('/telephony/softphone-config');
        if (!mounted) return;
        setConfig({
          providerMode: cfg.providerMode,
          numbers: cfg.numbers,
          assignedMobileNumber: cfg.assignedMobileNumber,
          canEditCallerId: cfg.canEditCallerId,
          dialMode: cfg.dialMode || cfg.compliance?.dialMode || 'live',
          callingMode: cfg.callingMode,
          allowDeviceSimCalling: cfg.allowDeviceSimCalling,
          walletBalanceInr: cfg.walletBalanceInr,
          lowWalletWarningInr: cfg.compliance?.lowWalletWarningInr,
        });

        if (cfg.endpoint?.username && cfg.endpoint?.password) {
          lastEndpointRef.current = {
            username: cfg.endpoint.username,
            password: cfg.endpoint.password,
          };
          retryCountRef.current = 0;
          startSipRegistration({
            username: cfg.endpoint.username,
            password: cfg.endpoint.password,
            onState: (st, err) => {
              setSipStatus(st, err || null);
              if (st === 'registered') {
                retryCountRef.current = 0;
                setReconnecting(false);
              } else if (st === 'error' && retryCountRef.current < 3 && lastEndpointRef.current && !err?.toLowerCase().includes('denied')) {
                retryCountRef.current += 1;
                setReconnecting(true);
                if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
                const delayMs = retryCountRef.current * 3000;
                retryTimerRef.current = setTimeout(() => {
                  if (mounted && lastEndpointRef.current) {
                    startSipRegistration({
                      username: lastEndpointRef.current.username,
                      password: lastEndpointRef.current.password,
                      onState: (nextSt, nextErr) => setSipStatus(nextSt, nextErr || null),
                    });
                  }
                }, delayMs);
              } else if (st === 'error') {
                setReconnecting(false);
              }
              if (st === 'registered' || st === 'unregistered' || st === 'error') {
                void apiFetch('/telephony/softphone/registration', {
                  method: 'POST',
                  body: JSON.stringify({
                    registered: st === 'registered',
                    username: cfg.endpoint?.username,
                  }),
                }).catch(() => undefined);
              }
            },
            onIncomingCall: (inc) => {
              setIncomingCall({
                id: `inc-${Date.now()}`,
                callUuid: inc.callUuid,
                source: 'inbound',
                direction: 'inbound',
                from: inc.callerId || 'Unknown',
                to: useTelephonyStore.getState().callerId || '',
                maskedFrom: inc.callerId || 'Unknown',
                maskedTo: useTelephonyStore.getState().callerId || '',
                customerName: inc.callerName || 'Incoming Caller',
                status: 'ringing',
                startedAt: new Date().toISOString(),
                durationSec: 0,
                billsec: 0,
                costInr: 0,
                recordingReady: false,
              });
            },
            onCallRinging: (info) => syncWebRtcState('ringing', undefined, info?.callUuid),
            onCallConnected: (info) => {
              void applyAudioOutputDevice(
                remoteAudioRef.current,
                localStorage.getItem(SPEAKER_STORAGE_KEY) || undefined,
              );
              syncWebRtcState('connected', undefined, info?.callUuid);
            },
            onCallTerminated: (info) => {
              syncWebRtcState('ended', info?.reason, info?.callUuid);
            },
            onCallFailed: (reason) => {
              syncWebRtcState('failed', reason);
            },
          });
        } else {
          setSipStatus('unregistered', 'No VOBIZ SIP endpoint assigned');
        }

        // Recover active call across tab refresh
        const live = await apiFetch<{ calls: TelephonyCall[] }>('/telephony/calls?status=in-progress');
        if (mounted && live.calls.length > 0) {
          setActiveCall(live.calls[0]);
          setSoftphoneOpen(true);
          setCallStatusOverride('On Call');
        }
      } catch {
        setSipStatus('error', 'Failed to load softphone configuration');
      }

      await refreshAudioDevices();
      if (navigator.permissions?.query) {
        try {
          const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (mounted && (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt')) {
            setMicPermission(res.state);
          }
        } catch {
          // ignore
        }
      }
    };

    void init();
    const mediaDevices = navigator.mediaDevices;
    const handleDeviceChange = () => {
      void refreshAudioDevices();
    };
    mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);
    return () => {
      mounted = false;
      mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      stopSipRegistration();
    };
  }, [isSessionActive, userId, refreshAudioDevices, setConfig, setSipStatus, setActiveCall, setSoftphoneOpen, setCallStatusOverride, setMicPermission]);

  useEffect(() => {
    void applyAudioOutputDevice(remoteAudioRef.current, selectedSpeaker || undefined);
  }, [selectedSpeaker, activeCall]);

  useEffect(() => {
    if (!activeCall) {
      stopLocalMediaStream();
    }
  }, [activeCall]);

  // Socket.IO telephony events
  useEffect(() => {
    if (!isSessionActive) return;
    const socket = getSocket();

    const onIncoming = (call: TelephonyCall) => {
      setIncomingCall(call);
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('Incoming Call — Solvance', {
          body: `${call.customerName || 'Unknown Caller'} (${call.maskedFrom})`,
        });
      }
    };

    const onUpdated = (call: TelephonyCall) => {
      const current = useTelephonyStore.getState().activeCall;
      if (current && current.callUuid === call.callUuid) {
        setActiveCall(call);
      }
    };

    const onEnded = (call: TelephonyCall) => {
      const current = useTelephonyStore.getState().activeCall;
      if (current && current.callUuid === call.callUuid) {
        setActiveCall(null);
        setWrapUpCall(call);
        setCallStatusOverride('Wrap-up');
      }
    };

    const onRecordingReady = () => {
      addToast({ title: 'Call recording ready', variant: 'default' });
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:updated', onUpdated);
    socket.on('call:ended', onEnded);
    socket.on('call:recording_ready', onRecordingReady);

    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:updated', onUpdated);
      socket.off('call:ended', onEnded);
      socket.off('call:recording_ready', onRecordingReady);
    };
  }, [isSessionActive, userId, setIncomingCall, setActiveCall, setWrapUpCall, setCallStatusOverride, addToast]);

  // Live call timer
  useEffect(() => {
    if (!activeCall) {
      setElapsedSec(0);
      return;
    }
    const base = activeCall.answeredAt ? Date.parse(activeCall.answeredAt) : Date.parse(activeCall.startedAt);
    const interval = setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [activeCall]);

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  // Live mic level meter while active call stream is running
  useEffect(() => {
    if (!activeCall || muted) {
      setMicLevelPct(0);
      return;
    }
    let cancelled = false;
    let rafId = 0;
    let ctx: AudioContext | null = null;
    let stream: MediaStream | null = null;
    const startMeter = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: selectedMic ? { deviceId: { exact: selectedMic } } : true });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const loop = () => {
          if (cancelled) return;
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            const amp = Math.abs(data[i] - 128) / 128;
            if (amp > peak) peak = amp;
          }
          setMicLevelPct(Math.min(100, Math.round(peak * 190)));
          rafId = requestAnimationFrame(loop);
        };
        rafId = requestAnimationFrame(loop);
      } catch {
        // Ignore meter error when mic unavailable
      }
    };
    void startMeter();
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
    };
  }, [activeCall, muted, selectedMic]);

  const handleDial = async (overrideReason?: string) => {
    setDialError(null);
    if (!overrideReason) setDncPrompt(null);
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        await ctx.resume().catch(() => undefined);
        await ctx.close().catch(() => undefined);
      }
      await acquireSelectedMicStream(selectedMic || undefined);
      await dialOutbound({
        to: dialInput,
        ...(overrideReason ? { dncOverrideReason: overrideReason } : {}),
      });
      setDncPrompt(null);
      setDncOverrideReason('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Call blocked';
      setDialError(msg);
      if (err instanceof ApiError && err.code === 'DNC_WARNING') {
        setDncPrompt({ canOverride: Boolean(err.canOverride) });
      }
    }
  };

  const handleToggleHold = async () => {
    if (!activeCall) return;
    const next = !onHold;
    setOnHold(next);
    await apiFetch(`/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/hold`, {
      method: 'POST',
      body: JSON.stringify({ onHold: next }),
    });
  };

  const handleSendDtmf = async (digit: string) => {
    if (activeCall) {
      if (activeCall.source === 'webrtc' || activeCall.callUuid.startsWith('webrtc-')) {
        sendWebRtcDtmf(digit);
      } else {
        await apiFetch(`/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/dtmf`, {
          method: 'POST',
          body: JSON.stringify({ digits: digit }),
        });
      }
    } else {
      setDialInput((prev) => `${prev}${digit}`);
    }
  };

  const handleTransfer = async () => {
    if (!activeCall || !transferTarget.trim()) return;
    await apiFetch(`/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ target: transferTarget.trim(), mode: transferMode }),
    });
    addToast({ title: `Call transferred (${transferMode})`, variant: 'success' });
    setTransferOpen(false);
    if (transferMode === 'blind') {
      setActiveCall(null);
      setWrapUpCall(activeCall);
      setCallStatusOverride('Wrap-up');
    }
  };

  const handleQuickNote = async () => {
    if (!activeCall?.accountId || !quickNote.trim()) return;
    await apiFetch(`/accounts/${activeCall.accountId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content: quickNote.trim() }),
    });
    setQuickNote('');
    addToast({ title: 'Note saved to account', variant: 'success' });
  };

  const handleSaveWrapUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wrapUpCall) return;
    if (!wrapDisp) {
      setWrapError('Please select a call disposition.');
      return;
    }
    setWrapError(null);
    await apiFetch(`/telephony/calls/${encodeURIComponent(wrapUpCall.callUuid)}/wrapup`, {
      method: 'POST',
      body: JSON.stringify({
        disposition: wrapDisp,
        notes: wrapNotes.trim(),
        nextActionDate: wrapNextDate,
      }),
    });
    setWrapUpCall(null);
    setWrapNotes('');
    setCallStatusOverride(null);
    addToast({ title: 'Call wrap-up saved', description: 'Dashboard KPIs & call log updated.', variant: 'success' });
  };

  if (!isSessionActive) return null;

  return (
    <>
      {/* Incoming Call Screen-Pop Modal */}
      {incomingCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incoming call"
          className="fixed right-4 top-20 z-50 w-80 rounded-card border border-primary bg-bg-surface p-4 text-text shadow-elevated ring-2 ring-primary ring-offset-2 ring-offset-bg"
        >
          <div className="flex items-center justify-between">
            <Badge variant="success">
              <PhoneIncoming className="h-3.5 w-3.5 animate-bounce" />
              Incoming Call
            </Badge>
            <span className="text-[11px] text-text-muted">{incomingCall.maskedFrom}</span>
          </div>

          <div className="mt-3">
            <p className="text-base font-bold text-text">{incomingCall.customerName || 'Unknown Caller'}</p>
            {incomingCall.accountNumber ? (
              <p className="text-xs text-text-muted">
                {incomingCall.accountNumber} • Overdue{' '}
                <span className="font-semibold text-primary">
                  {formatCurrency(incomingCall.overdueAmount || 0)}
                </span>
              </p>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="text-xs text-primary">Unmatched caller</p>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/telephony/leads', {
                      method: 'POST',
                      body: JSON.stringify({
                        customerName: `Lead ${incomingCall.maskedFrom}`,
                        phone: incomingCall.from,
                      }),
                    });
                    addToast({ title: 'Lead created from incoming caller', variant: 'success' });
                  }}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  + Create Lead
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            <Button
              variant="primary"
              className="flex-1"
              onClick={async () => {
                await acquireSelectedMicStream(selectedMic || undefined);
                await answerIncomingCall();
              }}
            >
              <Phone className="h-4 w-4" />
              Answer
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => void rejectIncomingCall()}>
              <PhoneOff className="h-4 w-4" />
              Reject
            </Button>
          </div>
        </div>
      )}

      {/* Required After-Call Wrap-Up Modal */}
      {wrapUpCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="After-call wrap-up"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--backdrop)] p-4 backdrop-blur-sm"
        >
          <Card className="w-full max-w-md p-6 shadow-elevated">
            <h2 className="text-lg font-bold text-text">After-Call Wrap-Up (Required)</h2>
            <p className="mt-1 text-xs text-text-muted">
              {wrapUpCall.customerName || wrapUpCall.maskedTo} • {wrapUpCall.accountNumber || 'Lead'}
            </p>

            <form onSubmit={handleSaveWrapUp} className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Disposition Code</label>
                <select
                  aria-label="Wrap-up disposition"
                  value={wrapDisp}
                  onChange={(e) => {
                    setWrapDisp(e.target.value);
                    if (wrapError) setWrapError(null);
                  }}
                  className="min-h-[42px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                >
                  <option value="">Select Disposition...</option>
                  <option value="PTP">PTP — Promise to Pay</option>
                  <option value="CBK">CBK — Callback Scheduled</option>
                  <option value="PAID">PAID — Payment Confirmed</option>
                  <option value="NO_ANSWER">No Answer</option>
                  <option value="BUSY">Busy</option>
                  <option value="WRONG_NUMBER">Wrong Number</option>
                  <option value="REFUSED">Refused to Pay</option>
                  <option value="NOT_REACHABLE">Not Reachable</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">Next Action Date</label>
                <input
                  type="date"
                  value={wrapNextDate}
                  onChange={(e) => setWrapNextDate(e.target.value)}
                  className="min-h-[42px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-muted">
                  Call Remarks <span className="text-text-placeholder">(Optional)</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Optional call remark..."
                  value={wrapNotes}
                  onChange={(e) => {
                    setWrapNotes(e.target.value);
                    if (wrapError) setWrapError(null);
                  }}
                  className={`w-full rounded-control border bg-bg-surface p-2.5 text-sm ${
                    wrapError ? 'border-danger ring-1 ring-danger' : 'border-border'
                  }`}
                />
                {wrapError && (
                  <p role="alert" className="mt-1 text-xs font-medium text-danger-fg">
                    {wrapError}
                  </p>
                )}
              </div>

              <div className="flex gap-2">
                <Button type="submit" className="flex-1">
                  Save Wrap-Up &amp; Return Available
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setWrapUpCall(null);
                    setCallStatusOverride(null);
                  }}
                >
                  Skip
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Dockable Softphone Widget — Obsidian Header + Clean White Keypad + Violet CTA */}
      {!softphoneOpen ? (
        isMobileApp ? null : (
        <button
          type="button"
          data-tour="softphone-trigger"
          onClick={() => setSoftphoneOpen(true)}
          aria-label="Open softphone"
          className="fixed bottom-5 right-5 z-40 flex h-13 items-center gap-2.5 rounded-full border border-[#0B2A2F] bg-[#0B2A2F] py-2 pl-2.5 pr-4 text-sm font-semibold text-white shadow-elevated transition-transform duration-150 ease-in-out hover:scale-105"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white">
            <Phone className="h-4 w-4" />
          </span>
          <span className="hidden sm:inline">Softphone</span>
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              sipStatus === 'registered'
                ? 'bg-[var(--ptp)]'
                : sipStatus === 'error'
                  ? 'bg-red-500'
                  : sipStatus === 'unregistered'
                    ? 'bg-slate-400'
                    : 'bg-amber-400'
            }`}
          />
        </button>
        )
      ) : (
        <Card
          data-tour="softphone-trigger"
          style={
            isMobileApp
              ? {
                  paddingTop: 'env(safe-area-inset-top)',
                  paddingBottom: 'env(safe-area-inset-bottom)',
                }
              : undefined
          }
          className={
            isMobileApp
              ? 'fixed inset-0 z-50 flex flex-col rounded-none border-0 bg-bg-surface text-text overflow-y-auto'
              : 'fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden border-border bg-bg-surface text-text shadow-elevated'
          }
        >
          {/* Dark Obsidian Header */}
          <div className="flex items-center justify-between bg-navy-900 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-brand">
                <Phone className="h-4 w-4" />
              </span>
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-bold leading-none text-white">Solvance Softphone</p>
                {dialMode === 'test' && (
                  <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 border border-amber-400/40">
                    Test mode
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                title={sipError || sipStatus}
                className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-navy-800 px-2.5 py-0.5 text-[11px] font-medium ${
                  sipStatus === 'registered'
                    ? 'text-emerald-400'
                    : sipStatus === 'error'
                      ? 'text-red-400'
                      : sipStatus === 'unregistered'
                        ? 'text-slate-300'
                        : 'text-amber-300'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    sipStatus === 'registered'
                      ? 'bg-emerald-400'
                      : sipStatus === 'error'
                        ? 'bg-red-500'
                        : sipStatus === 'unregistered'
                          ? 'bg-slate-400'
                          : 'bg-amber-400'
                  }`}
                />
                {activeCall
                  ? onHold
                    ? 'On Hold'
                    : activeCall.status === 'ringing' || activeCall.status === 'initiating'
                      ? activeCall.status === 'initiating'
                        ? 'Dialing'
                        : 'Ringing'
                      : 'Call Connected'
                  : providerMode === 'unconfigured'
                    ? 'Not Configured'
                    : micPermission === 'denied'
                      ? 'Microphone Permission Required'
                      : reconnecting
                        ? 'Reconnecting'
                        : sipStatus === 'registered'
                          ? 'Ready to Call'
                          : sipStatus === 'error'
                            ? sipError?.toLowerCase().includes('login') || sipError?.toLowerCase().includes('auth')
                              ? 'Authentication Failed'
                              : 'Call Failed'
                            : sipStatus === 'unregistered'
                              ? 'Disconnected'
                              : 'Connecting'}
              </span>
              {(sipStatus === 'error' || sipStatus === 'unregistered') && lastEndpointRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    if (!lastEndpointRef.current) return;
                    retryCountRef.current = 0;
                    setReconnecting(false);
                    startSipRegistration({
                      username: lastEndpointRef.current.username,
                      password: lastEndpointRef.current.password,
                      onState: (st, err) => setSipStatus(st, err || null),
                    });
                  }}
                  className="rounded border border-white/15 bg-navy-800 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-white/10"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                aria-label="Minimize softphone"
                onClick={() => setSoftphoneOpen(false)}
                className="rounded-lg border border-white/10 bg-navy-800 p-1.5 text-slate-300 hover:text-white"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-3 p-4 text-xs">
            {activeCall ? (
              /* Active Call Controls */
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-border bg-bg p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-text">
                      {activeCall.customerName && !activeCall.customerName.includes('TEST')
                        ? activeCall.customerName
                        : activeCall.maskedTo}
                    </p>
                    <p className="truncate text-[11px] text-text-muted">
                      {activeCall.accountNumber && !activeCall.accountNumber.includes('TEST')
                        ? activeCall.accountNumber
                        : activeCall.callUuid.slice(0, 12)}{' '}
                      • {activeCall.status}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-primary">
                      {formatTimer(elapsedSec)}
                    </p>
                    <span className="inline-flex items-center gap-1 text-[10px] text-text-muted">
                      <Signal className="h-3 w-3 text-success" /> HD Audio
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-1">
                  <Mic className="h-3 w-3 text-text-muted" />
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-muted">
                    <div className="h-full bg-emerald-500 transition-all duration-75" style={{ width: `${micLevelPct}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setMuted(!muted)}
                    aria-label="Toggle mute"
                    className={
                      muted
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-bg-surface text-text hover:bg-bg-muted'
                    }
                  >
                    {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleToggleHold()}
                    aria-label="Toggle hold"
                    className={
                      onHold
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-bg-surface text-text hover:bg-bg-muted'
                    }
                  >
                    {onHold ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDtmfOpen((v) => !v)}
                    aria-label="DTMF keypad"
                    className={
                      dtmfOpen
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-bg-surface text-text hover:bg-bg-muted'
                    }
                  >
                    <Grid3X3 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setTransferOpen((v) => !v)}
                    aria-label="Transfer call"
                    className={
                      transferOpen
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-border bg-bg-surface text-text hover:bg-bg-muted'
                    }
                  >
                    <PhoneForwarded className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {dtmfOpen && (
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-bg p-2">
                    {DIAL_KEYS.map(({ digit, sub }) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => void handleSendDtmf(digit)}
                        className="flex h-10 flex-col items-center justify-center rounded-lg border border-border bg-bg-surface font-semibold text-text hover:bg-bg-muted"
                      >
                        <span className="text-xs leading-none">{digit}</span>
                        {sub && <span className="mt-0.5 text-[9px] font-medium text-text-placeholder">{sub}</span>}
                      </button>
                    ))}
                  </div>
                )}

                {transferOpen && (
                  <div className="space-y-2 rounded-xl border border-border bg-bg p-2.5">
                    <input
                      type="text"
                      placeholder="Target SIP / phone..."
                      value={transferTarget}
                      onChange={(e) => setTransferTarget(e.target.value)}
                      className="w-full rounded-lg border border-border bg-bg-surface px-2.5 py-1.5 text-xs text-text"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={transferMode}
                        onChange={(e) => setTransferMode(e.target.value as 'blind' | 'attended')}
                        className="rounded-lg border border-border bg-bg-surface px-2 py-1 text-xs text-text"
                      >
                        <option value="blind">Blind</option>
                        <option value="attended">Attended</option>
                      </select>
                      <Button size="sm" className="flex-1" onClick={() => void handleTransfer()}>
                        Transfer
                      </Button>
                    </div>
                  </div>
                )}

                {activeCall.accountId && (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="Quick in-call note..."
                      value={quickNote}
                      onChange={(e) => setQuickNote(e.target.value)}
                      className="flex-1 rounded-lg border border-border bg-bg-muted px-2.5 py-1.5 text-xs text-text placeholder:text-text-placeholder"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleQuickNote()}
                    >
                      Save
                    </Button>
                  </div>
                )}

                <Button variant="danger" className="w-full" onClick={() => void hangupActiveCall()}>
                  <PhoneOff className="h-4 w-4" />
                  Hang Up
                </Button>
              </div>
            ) : deviceSimHandoff ? (
              /* Desktop Device SIM Handoff Card (QR + Copy + Optional tel:) */
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Badge variant="success">Device SIM (₹0 VoBiz Credits)</Badge>
                  <button
                    type="button"
                    onClick={() => setDeviceSimHandoff(null)}
                    className="text-text-muted hover:text-text"
                    aria-label="Close SIM handoff"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="rounded-xl border border-border bg-bg p-3 text-center space-y-2">
                  <p className="text-[11px] font-medium text-text-muted">
                    Scan with your phone camera to dial via your SIM (no Bluetooth or Phone Link needed)
                  </p>
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR to dial ${deviceSimHandoff.phone}`}
                      className="mx-auto h-36 w-36 rounded-lg border border-border bg-white p-1.5"
                    />
                  ) : (
                    <div className="mx-auto flex h-36 w-36 items-center justify-center rounded-lg border border-border bg-bg-surface">
                      <QrCode className="h-8 w-8 text-text-muted" />
                    </div>
                  )}
                  <p className="font-mono text-sm font-bold text-text">{deviceSimHandoff.phone}</p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(deviceSimHandoff.phone);
                      setCopiedSim(true);
                      setTimeout(() => setCopiedSim(false), 1800);
                    }}
                  >
                    {copiedSim ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSim ? 'Copied' : 'Copy Number'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      window.location.href = deviceSimHandoff.telUri;
                    }}
                  >
                    <Phone className="h-3.5 w-3.5" /> Open PC Dialer
                  </Button>
                </div>

                <Button
                  className="w-full"
                  size="sm"
                  onClick={() => {
                    const call = deviceSimHandoff.call;
                    setDeviceSimHandoff(null);
                    setWrapUpCall(call);
                    setCallStatusOverride('Wrap-up');
                  }}
                >
                  Log Call Outcome / Disposition
                </Button>
              </div>
            ) : (
              /* Manual Dial Pad */
              <div className="space-y-2.5">
                {allowDeviceSimCalling && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-bg p-1.5">
                    <span className="text-[11px] font-medium text-text-muted">Call Route</span>
                    <div className="inline-flex rounded-md border border-border bg-bg-surface p-0.5 text-[10px]">
                      <button
                        type="button"
                        onClick={() => void setCallingMode('vobiz')}
                        className={`rounded px-2 py-1 font-semibold transition-colors ${
                          callingMode === 'vobiz'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-text-secondary hover:text-text'
                        }`}
                      >
                        VoBiz WebRTC
                      </button>
                      <button
                        type="button"
                        onClick={() => void setCallingMode('device_sim')}
                        className={`rounded px-2 py-1 font-semibold transition-colors ${
                          callingMode === 'device_sim'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-text-secondary hover:text-text'
                        }`}
                      >
                        Device SIM (Save Credits)
                      </button>
                    </div>
                  </div>
                )}
                <div>
                  <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-text-muted">
                    <span>Caller ID</span>
                    {!canEditCallerId && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-primary">
                        <Lock className="h-3 w-3" /> Read-Only
                      </span>
                    )}
                  </label>
                  {sipStatus === 'error' && sipError && (
                    <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-2 text-[11px] text-danger-fg">
                      <span className="flex-1 break-words">{sipError}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            setSipStatus('registering', null);
                            const cfg = await apiFetch<{
                              endpoint: { username: string; password: string } | null;
                            }>('/telephony/softphone-config?reprovision=1');
                            if (cfg.endpoint) {
                              startSipRegistration({
                                username: cfg.endpoint.username,
                                password: cfg.endpoint.password,
                                onState: (st, err) => setSipStatus(st, err || null),
                              });
                            } else {
                              setSipStatus('unregistered', 'No VOBIZ SIP endpoint assigned');
                            }
                          } catch {
                            setSipStatus('error', 'Retry failed — check server connectivity');
                          }
                        }}
                        className="shrink-0 rounded border border-danger/40 bg-white px-2 py-0.5 text-[10px] font-semibold text-danger-fg hover:bg-danger-soft"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {canEditCallerId ? (
                    <select
                      aria-label="Caller ID"
                      value={callerId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCallerId(val);
                        try {
                          const uid = useAuthStore.getState().user?.id || 'default';
                          localStorage.setItem(`solvance_last_caller_id_${uid}`, val);
                        } catch {
                          // ignore storage error
                        }
                      }}
                      className="min-h-[36px] w-full rounded-lg border border-border bg-bg-muted px-2.5 text-xs text-text"
                    >
                      <option value="">Select Caller ID...</option>
                      {numbers.map((n) => (
                        <option key={n.id} value={n.number}>
                          {n.label || n.number}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="space-y-1.5">
                      <input
                        type="text"
                        readOnly
                        disabled
                        aria-label="Assigned Mobile Number (Read-Only)"
                        title="To update or change your assigned mobile number, please contact your Super Admin."
                        value={assignedMobileNumber || callerId || 'No mobile number assigned'}
                        className="min-h-[36px] w-full cursor-not-allowed rounded-lg border border-border bg-bg-muted px-2.5 font-mono text-xs font-semibold text-text-secondary"
                      />
                      <p className="rounded-lg bg-primary-soft px-2.5 py-1.5 text-[10px] font-medium text-primary">
                        To update or change your assigned mobile number, please contact your Super Admin.
                      </p>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <input
                    type="tel"
                    value={dialInput}
                    onChange={(e) => setDialInput(e.target.value)}
                    placeholder="Enter 10-digit or +91..."
                    aria-label="Phone number to dial"
                    className="min-h-[42px] w-full rounded-control border border-border bg-bg-muted px-3 pr-8 text-sm font-semibold text-text placeholder:text-text-placeholder"
                  />
                  {dialInput && (
                    <button
                      type="button"
                      onClick={() => setDialInput('')}
                      aria-label="Clear number"
                      className="absolute right-2.5 top-3 text-text-muted hover:text-text"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {dialError && (
                  <div role="alert" className="rounded-lg bg-danger-soft p-2 text-[11px] font-medium text-danger-fg space-y-2">
                    <p>{dialError}</p>
                    {dncPrompt?.canOverride && (
                      <div className="space-y-1.5 border-t border-danger/20 pt-2">
                        <input
                          type="text"
                          value={dncOverrideReason}
                          onChange={(e) => setDncOverrideReason(e.target.value)}
                          placeholder="Enter Admin override reason (audit logged)..."
                          className="w-full rounded border border-border bg-bg-surface px-2 py-1 text-[11px] text-text"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full"
                          disabled={dncOverrideReason.trim().length < 3}
                          onClick={() => void handleDial(dncOverrideReason.trim())}
                        >
                          Override DND &amp; Dial
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  {DIAL_KEYS.map(({ digit, sub }) => (
                    <button
                      key={digit}
                      type="button"
                      onClick={() => setDialInput((prev) => `${prev}${digit}`)}
                      className={
                        isMobileApp
                          ? 'flex min-h-[64px] flex-col items-center justify-center rounded-2xl border border-border bg-bg-surface font-semibold text-text shadow-2xs transition-transform active:scale-95'
                          : 'flex h-11 flex-col items-center justify-center rounded-xl border border-border bg-bg-surface font-semibold text-text shadow-2xs transition-colors hover:bg-bg-muted'
                      }
                    >
                      <span className="text-sm leading-none">{digit}</span>
                      {sub && <span className="mt-0.5 text-[9px] font-semibold tracking-wider text-text-placeholder">{sub}</span>}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-text-muted">
                  <div className="flex items-center gap-1 rounded border border-border bg-bg-muted px-2 py-1">
                    <Mic className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
                    <select
                      aria-label="Microphone input device"
                      value={selectedMic}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedMic(val);
                        localStorage.setItem(MIC_STORAGE_KEY, val);
                        setVobizMicDevice(val || undefined);
                        if (activeCall) {
                          void acquireSelectedMicStream(val || undefined);
                        }
                      }}
                      className="w-full truncate bg-transparent text-[11px] text-text focus:outline-none"
                    >
                      {inputDevices.length === 0 ? (
                        <option value="">Default Microphone</option>
                      ) : (
                        inputDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Microphone ${i + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="flex items-center gap-1 rounded border border-border bg-bg-muted px-2 py-1">
                    <Volume2 className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
                    <select
                      aria-label="Speaker output device"
                      value={selectedSpeaker}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedSpeaker(val);
                        localStorage.setItem(SPEAKER_STORAGE_KEY, val);
                        void applyAudioOutputDevice(remoteAudioRef.current, val || undefined);
                      }}
                      className="w-full truncate bg-transparent text-[11px] text-text focus:outline-none"
                    >
                      {outputDevices.length === 0 ? (
                        <option value="">Default Speaker</option>
                      ) : (
                        outputDevices.map((d, i) => (
                          <option key={d.deviceId || i} value={d.deviceId}>
                            {d.label || `Speaker ${i + 1}`}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                <Button
                  className="w-full"
                  onClick={() => void handleDial()}
                  disabled={
                    dialInFlight ||
                    sipStatus !== 'registered' ||
                    dialInput.replace(/\D/g, '').length < 3 ||
                    !(canEditCallerId ? callerId : assignedMobileNumber || callerId)
                  }
                >
                  <Phone className="h-4 w-4" />
                  Call (+91)
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}
      <audio id="remoteAudio" ref={remoteAudioRef} autoPlay playsInline className="hidden" />
    </>
  );
}
