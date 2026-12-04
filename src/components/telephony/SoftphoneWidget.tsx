import { useEffect, useState } from 'react';
import {
  Grid3X3,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Phone,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  Play,
  Signal,
  Volume2,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { playRingtoneBeep, startSipRegistration, stopSipRegistration } from '@/services/sipClient';
import { TelephonyCall, useTelephonyStore, VobizNumberOption } from '@/store/useTelephonyStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { formatCurrency } from '@/lib/utils';

const DIAL_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export function SoftphoneWidget() {
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const {
    providerMode,
    sipStatus,
    sipError,
    softphoneOpen,
    activeCall,
    incomingCall,
    wrapUpCall,
    callerId,
    numbers,
    muted,
    onHold,
    setSoftphoneOpen,
    setSipStatus,
    setMicPermission,
    setConfig,
    setCallerId,
    setActiveCall,
    setIncomingCall,
    setWrapUpCall,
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
  const [dtmfOpen, setDtmfOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState('');
  const [transferMode, setTransferMode] = useState<'blind' | 'attended'>('blind');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [quickNote, setQuickNote] = useState('');
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMic, setSelectedMic] = useState('');

  // Wrap-up state
  const [wrapDisp, setWrapDisp] = useState('PTP');
  const [wrapNotes, setWrapNotes] = useState('');
  const [wrapError, setWrapError] = useState<string | null>(null);
  const [wrapNextDate, setWrapNextDate] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  );

  // Initialize softphone config, SIP registration & recover active calls on refresh
  useEffect(() => {
    if (!token) return;
    let mounted = true;

    const init = async () => {
      try {
        const cfg = await apiFetch<{
          providerMode: 'mock' | 'vobiz';
          wssUrl: string;
          endpoint: { username: string; password: string; sipUri: string } | null;
          numbers: VobizNumberOption[];
          walletBalanceInr: number;
          compliance: { lowWalletWarningInr: number };
        }>('/telephony/softphone-config');
        if (!mounted) return;
        setConfig({
          providerMode: cfg.providerMode,
          numbers: cfg.numbers,
          walletBalanceInr: cfg.walletBalanceInr,
          lowWalletWarningInr: cfg.compliance?.lowWalletWarningInr,
        });

        if (cfg.providerMode === 'vobiz' && cfg.endpoint) {
          void startSipRegistration({
            wssUrl: cfg.wssUrl,
            sipUri: cfg.endpoint.sipUri,
            username: cfg.endpoint.username,
            password: cfg.endpoint.password,
            onState: (st, err) => setSipStatus(st, err || null),
          });
        } else {
          setSipStatus('registered', null);
        }

        // Recover active call across tab refresh
        const live = await apiFetch<{ calls: TelephonyCall[] }>('/telephony/calls?status=in-progress');
        if (mounted && live.calls.length > 0) {
          setActiveCall(live.calls[0]);
          setSoftphoneOpen(true);
          setCallStatusOverride('On Call');
        }
      } catch {
        // ignore init failure
      }

      if (navigator.mediaDevices?.enumerateDevices) {
        try {
          const devs = await navigator.mediaDevices.enumerateDevices();
          if (mounted) {
            setAudioDevices(devs.filter((d) => d.kind === 'audioinput'));
          }
        } catch {
          // ignore
        }
      }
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
    return () => {
      mounted = false;
      stopSipRegistration();
    };
  }, [token, setConfig, setSipStatus, setActiveCall, setSoftphoneOpen, setCallStatusOverride, setMicPermission]);

  // Socket.IO telephony events
  useEffect(() => {
    if (!token) return;
    const socket = getSocket();

    const onIncoming = (call: TelephonyCall) => {
      setIncomingCall(call);
      playRingtoneBeep();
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
  }, [token, setIncomingCall, setActiveCall, setWrapUpCall, setCallStatusOverride, addToast]);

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

  const handleDial = async () => {
    setDialError(null);
    try {
      await dialOutbound({ to: dialInput });
    } catch (err) {
      setDialError(err instanceof Error ? err.message : 'Call blocked');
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
      await apiFetch(`/telephony/calls/${encodeURIComponent(activeCall.callUuid)}/dtmf`, {
        method: 'POST',
        body: JSON.stringify({ digits: digit }),
      });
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
    if (wrapNotes.trim().length < 5) {
      setWrapError('Call remark is compulsory after every call (minimum 5 characters).');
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

  if (!token) return null;

  return (
    <>
      {/* Incoming Call Screen-Pop Modal — Navy card with orange pulsing ring */}
      {incomingCall && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incoming call"
          className="fixed right-4 top-20 z-50 w-80 rounded-2xl border border-accent bg-navy-900 p-4 text-white shadow-elevated ring-2 ring-accent ring-offset-2 ring-offset-bg"
        >
          <div className="flex items-center justify-between">
            <Badge variant="success" className="border-success/40 bg-success/20 text-white">
              <PhoneIncoming className="h-3.5 w-3.5 animate-bounce" />
              Incoming Call
            </Badge>
            <span className="text-[11px] text-sidebar-fg">{incomingCall.maskedFrom}</span>
          </div>

          <div className="mt-3">
            <p className="text-base font-bold text-white">{incomingCall.customerName || 'Unknown Caller'}</p>
            {incomingCall.accountNumber ? (
              <p className="text-xs text-sidebar-fg">
                {incomingCall.accountNumber} • Overdue{' '}
                <span className="font-semibold text-sidebar-activeIcon">
                  {formatCurrency(incomingCall.overdueAmount || 0)}
                </span>
              </p>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="text-xs text-sidebar-activeIcon">Unmatched caller</p>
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
                  className="text-[11px] font-semibold text-sidebar-activeIcon hover:underline"
                >
                  + Create Lead
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            <Button
              variant="primary"
              className="flex-1 bg-success text-white hover:opacity-90"
              onClick={() => void answerIncomingCall()}
            >
              <Phone className="h-4 w-4" />
              Answer
            </Button>
            <Button variant="danger" className="flex-1 bg-danger text-white" onClick={() => void rejectIncomingCall()}>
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
                  onChange={(e) => setWrapDisp(e.target.value)}
                  className="min-h-[42px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
                >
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
                  Call Remarks (Compulsory) <span className="text-danger">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  placeholder="Enter compulsory call remark (minimum 5 characters)..."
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

              <Button type="submit" className="w-full">
                Save Wrap-Up &amp; Return Available
              </Button>
            </form>
          </Card>
        </div>
      )}

      {/* Dockable Softphone Widget — Navy surface, green/red call actions, orange focus/timer/mute */}
      {!softphoneOpen ? (
        <button
          type="button"
          onClick={() => setSoftphoneOpen(true)}
          aria-label="Open softphone"
          className="fixed bottom-5 right-5 z-40 flex h-14 items-center gap-2 rounded-full border border-navy-700 bg-navy-900 px-4 text-sm font-semibold text-white shadow-elevated transition-transform hover:scale-105"
        >
          <Phone className="h-5 w-5 text-sidebar-activeIcon" />
          <span className="hidden sm:inline">Softphone</span>
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              sipStatus === 'registered' ? 'bg-success' : 'bg-warning'
            }`}
          />
        </button>
      ) : (
        <Card className="fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden border-navy-700 bg-navy-900 text-white shadow-elevated">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-navy-800 bg-navy-800 px-4 py-2.5 text-white">
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-sidebar-activeIcon" />
              <span className="text-xs font-bold">
                Solvance Softphone ({providerMode.toUpperCase()})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                title={sipError || sipStatus}
                className={`h-2 w-2 rounded-full ${
                  sipStatus === 'registered' ? 'bg-success' : 'bg-warning'
                }`}
              />
              <button
                type="button"
                aria-label="Minimize softphone"
                onClick={() => setSoftphoneOpen(false)}
                className="rounded p-1 text-sidebar-fg hover:bg-navy-700 hover:text-white"
              >
                <Minimize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-3 p-4 text-xs">
            {activeCall ? (
              /* Active Call Controls */
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-navy-700 bg-navy-800 p-3">
                  <div>
                    <p className="text-sm font-bold text-white">
                      {activeCall.customerName || activeCall.maskedTo}
                    </p>
                    <p className="text-[11px] text-sidebar-fg">
                      {activeCall.accountNumber || activeCall.maskedTo} • {activeCall.status}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-sidebar-activeIcon">
                      {formatTimer(elapsedSec)}
                    </p>
                    <span className="inline-flex items-center gap-1 text-[10px] text-sidebar-fg">
                      <Signal className="h-3 w-3 text-success" /> HD Audio
                    </span>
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
                        ? 'border-accent bg-accent/20 text-sidebar-activeIcon'
                        : 'border-navy-700 bg-navy-800 text-white hover:bg-navy-700'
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
                        ? 'border-accent bg-accent/20 text-sidebar-activeIcon'
                        : 'border-navy-700 bg-navy-800 text-white hover:bg-navy-700'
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
                        ? 'border-accent bg-accent/20 text-sidebar-activeIcon'
                        : 'border-navy-700 bg-navy-800 text-white hover:bg-navy-700'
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
                        ? 'border-accent bg-accent/20 text-sidebar-activeIcon'
                        : 'border-navy-700 bg-navy-800 text-white hover:bg-navy-700'
                    }
                  >
                    <PhoneForwarded className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {dtmfOpen && (
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-navy-700 p-2">
                    {DIAL_KEYS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => void handleSendDtmf(k)}
                        className="h-9 rounded-lg border border-navy-700 bg-navy-800 font-semibold text-white hover:bg-navy-700"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                )}

                {transferOpen && (
                  <div className="space-y-2 rounded-xl border border-navy-700 p-2.5">
                    <input
                      type="text"
                      placeholder="Target SIP / phone..."
                      value={transferTarget}
                      onChange={(e) => setTransferTarget(e.target.value)}
                      className="w-full rounded-lg border border-navy-700 bg-navy-800 px-2.5 py-1.5 text-xs text-white"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={transferMode}
                        onChange={(e) => setTransferMode(e.target.value as 'blind' | 'attended')}
                        className="rounded-lg border border-navy-700 bg-navy-800 px-2 py-1 text-xs text-white"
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
                      className="flex-1 rounded-lg border border-navy-700 bg-navy-800 px-2.5 py-1.5 text-xs text-white placeholder:text-sidebar-fg"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleQuickNote()}
                      className="border-navy-700 bg-navy-800 text-white hover:bg-navy-700"
                    >
                      Save
                    </Button>
                  </div>
                )}

                <Button variant="danger" className="w-full bg-danger text-white" onClick={() => void hangupActiveCall()}>
                  <PhoneOff className="h-4 w-4" />
                  Hang Up
                </Button>
              </div>
            ) : (
              /* Manual Dial Pad */
              <div className="space-y-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-sidebar-fg">Caller ID</label>
                  <select
                    aria-label="Caller ID"
                    value={callerId}
                    onChange={(e) => setCallerId(e.target.value)}
                    className="min-h-[36px] w-full rounded-lg border border-navy-700 bg-navy-800 px-2.5 text-xs text-white"
                  >
                    {numbers.map((n) => (
                      <option key={n.id} value={n.number}>
                        {n.number} — {n.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <input
                    type="tel"
                    value={dialInput}
                    onChange={(e) => setDialInput(e.target.value)}
                    placeholder="Enter 10-digit or +91..."
                    aria-label="Phone number to dial"
                    className="min-h-[42px] w-full rounded-control border border-navy-700 bg-navy-800 px-3 pr-8 text-sm font-semibold text-white placeholder:text-sidebar-fg"
                  />
                  {dialInput && (
                    <button
                      type="button"
                      onClick={() => setDialInput('')}
                      aria-label="Clear number"
                      className="absolute right-2.5 top-3 text-sidebar-fg hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {dialError && (
                  <p role="alert" className="rounded-lg bg-danger/20 p-2 text-[11px] font-medium text-white">
                    {dialError}
                  </p>
                )}

                <div className="grid grid-cols-3 gap-1.5">
                  {DIAL_KEYS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setDialInput((prev) => `${prev}${k}`)}
                      className="h-9 rounded-lg border border-navy-700 bg-navy-800 font-semibold text-white hover:bg-navy-700"
                    >
                      {k}
                    </button>
                  ))}
                </div>

                {audioDevices.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-sidebar-fg">
                    <Volume2 className="h-3.5 w-3.5 shrink-0" />
                    <select
                      aria-label="Audio input device"
                      value={selectedMic}
                      onChange={(e) => setSelectedMic(e.target.value)}
                      className="w-full truncate rounded border border-navy-700 bg-navy-800 px-2 py-1 text-[11px] text-white"
                    >
                      {audioDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <Button
                  className="w-full bg-success text-white hover:opacity-90"
                  onClick={() => void handleDial()}
                  disabled={!dialInput.trim()}
                >
                  <Phone className="h-4 w-4" />
                  Call (+91)
                </Button>
              </div>
            )}
          </div>
        </Card>
      )}
    </>
  );
}
