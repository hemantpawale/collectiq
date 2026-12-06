import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Mic,
  RefreshCw,
  Volume2,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useTelephonyStore } from '@/store/useTelephonyStore';

interface DiagnosticCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  fixHint?: string;
}

interface DoctorCallRow {
  callUuid: string;
  direction: string;
  from: string;
  maskedTo: string;
  customerName?: string;
  status: string;
  hangupCause?: string;
  talkSeconds: number;
  costInr: number;
  recordingStatus: string;
  recordingValidationError?: string;
  source: string;
  startedAt: string;
}

interface CallDoctorResponse {
  providerMode: string;
  dialMode?: 'live' | 'test';
  dialGuardRemoved?: boolean;
  wssUrl: string;
  publicBaseUrl: string;
  applicationId: string;
  turnConfigured: boolean;
  webhookUrls?: {
    answer: string;
    ring: string;
    hangup: string;
    recording: string;
  };
  checks: DiagnosticCheck[];
  last10Calls: DoctorCallRow[];
}

export function CallDoctorPanel() {
  const sipStatus = useTelephonyStore((s) => s.sipStatus);
  const sipError = useTelephonyStore((s) => s.sipError);

  const [doctor, setDoctor] = useState<CallDoctorResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [iceStatus, setIceStatus] = useState<'idle' | 'testing' | 'pass' | 'warn' | 'fail'>('idle');
  const [iceSummary, setIceSummary] = useState('Not tested yet');

  const [dryRunPhone, setDryRunPhone] = useState('');
  const [dryRunRole, setDryRunRole] = useState('');
  const [dryRunDncReason, setDryRunDncReason] = useState('');
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [dryRunResult, setDryRunResult] = useState<{
    allowed: boolean;
    reason: string;
    code?: string;
    normalizedNumber: string | null;
    testedCallerId: string | null;
    testedRole: string;
    dialMode: string;
    dialGuardRemoved: boolean;
    checks: Array<{ name: string; status: 'pass' | 'warn' | 'fail'; detail: string }>;
  } | null>(null);

  const handleDryRunTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dryRunPhone.trim()) return;
    setDryRunLoading(true);
    try {
      const res = await apiFetch<NonNullable<typeof dryRunResult>>('/telephony/dial-policy/test-number', {
        method: 'POST',
        body: JSON.stringify({
          phone: dryRunPhone.trim(),
          ...(dryRunRole ? { simulateRole: dryRunRole } : {}),
          ...(dryRunDncReason.trim() ? { dncOverrideReason: dryRunDncReason.trim() } : {}),
        }),
      });
      setDryRunResult(res);
    } finally {
      setDryRunLoading(false);
    }
  };

  const runServerDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<CallDoctorResponse>('/telephony/call-doctor');
      setDoctor(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void runServerDiagnostics();
    return () => {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      void audioCtxRef.current?.close();
    };
  }, [runServerDiagnostics]);

  const toggleMicMeter = async () => {
    if (micActive) {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      await audioCtxRef.current?.close();
      audioCtxRef.current = null;
      setMicActive(false);
      setMicLevel(0);
      return;
    }

    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      setMicActive(true);

      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const v = Math.abs(data[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        setMicLevel(Math.min(100, Math.round(peak * 180)));
        micRafRef.current = requestAnimationFrame(tick);
      };
      micRafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      setMicError(err instanceof Error ? err.message : 'Microphone access denied');
    }
  };

  const testSpeakerTone = () => {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    // Play a short clean two-note PCM audio buffer (zero oscillator nodes)
    const sampleRate = ctx.sampleRate || 44100;
    const frameCount = Math.floor(sampleRate * 0.45);
    const audioBuffer = ctx.createBuffer(1, frameCount, sampleRate);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      const t = i / sampleRate;
      const env = Math.max(0, 1 - t / 0.45);
      const chord = Math.cos(2 * Math.PI * 523.25 * t) * 0.5 + Math.cos(2 * Math.PI * 659.25 * t) * 0.5;
      channelData[i] = chord * 0.12 * env;
    }
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    source.start();
    setTimeout(() => void ctx.close(), 600);
  };

  const testIceConnectivity = async () => {
    setIceStatus('testing');
    setIceSummary('Gathering STUN/TURN ICE candidates...');
    try {
      const cfg = await apiFetch<{ iceServers?: RTCIceServer[] }>('/telephony/softphone-config');
      const pc = new RTCPeerConnection({
        iceServers: cfg.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      const types = new Set<string>();
      pc.onicecandidate = (e) => {
        if (e.candidate?.candidate) {
          const match = /typ\s(\w+)/.exec(e.candidate.candidate);
          if (match?.[1]) types.add(match[1]);
        }
      };
      pc.createDataChannel('doctor');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await new Promise((r) => setTimeout(r, 2000));
      pc.close();
      const found = Array.from(types);
      const hasSrflx = types.has('srflx') || types.has('relay');
      setIceStatus(hasSrflx ? 'pass' : found.length > 0 ? 'warn' : 'fail');
      setIceSummary(
        found.length > 0
          ? `ICE candidates gathered: ${found.join(', ')}`
          : 'No ICE candidates gathered (UDP/STUN may be blocked by firewall).',
      );
    } catch (err) {
      setIceStatus('fail');
      setIceSummary(err instanceof Error ? err.message : 'ICE probe failed');
    }
  };

  const renderIcon = (st: 'pass' | 'warn' | 'fail') => {
    if (st === 'pass') return <CheckCircle2 className="h-4 w-4 text-success-fg" />;
    if (st === 'warn') return <AlertTriangle className="h-4 w-4 text-warning-fg" />;
    return <XCircle className="h-4 w-4 text-danger-fg" />;
  };

  return (
    <div className="space-y-6">
      {/* Live Browser Media & WebRTC Probe */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 text-xs space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-text">Microphone Live Level</p>
            <Badge variant={micActive ? 'success' : 'neutral'}>{micActive ? 'Listening' : 'Idle'}</Badge>
          </div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-bg-muted">
            <div
              className="h-full bg-primary transition-all duration-75"
              style={{ width: `${micLevel}%` }}
            />
          </div>
          {micError && <p className="text-danger-fg">{micError}</p>}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void toggleMicMeter()}>
              <Mic className="h-3.5 w-3.5" /> {micActive ? 'Stop Mic Meter' : 'Test Microphone'}
            </Button>
            <Button size="sm" variant="outline" onClick={testSpeakerTone}>
              <Volume2 className="h-3.5 w-3.5" /> Speaker Chime
            </Button>
          </div>
        </Card>

        <Card className="p-4 text-xs space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-text">Browser SIP / WSS Status</p>
            <Badge variant={sipStatus === 'registered' ? 'success' : sipStatus === 'error' ? 'danger' : 'warning'}>
              {sipStatus}
            </Badge>
          </div>
          <p className="font-mono text-[11px] text-text-muted">{doctor?.wssUrl || 'wss://registrar.vobiz.ai:5063'}</p>
          {sipError && <p className="text-danger-fg">{sipError}</p>}
        </Card>

        <Card className="p-4 text-xs space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-text">WebRTC STUN / TURN ICE</p>
            <Badge variant={iceStatus === 'pass' ? 'success' : iceStatus === 'fail' ? 'danger' : 'warning'}>
              {iceStatus}
            </Badge>
          </div>
          <p className="text-[11px] text-text-muted">{iceSummary}</p>
          <Button size="sm" variant="outline" onClick={() => void testIceConnectivity()}>
            <Activity className="h-3.5 w-3.5" /> Probe ICE / STUN
          </Button>
        </Card>
      </div>

      {/* Server & VOBIZ Account Checks */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-text">VOBIZ End-to-End Call Doctor</h2>
            <p className="text-xs text-text-muted">
              Verifies REST auth, prepaid wallet, public webhooks, Vobiz Voice App attachment, SIP endpoints &amp; NAT traversal.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-text-muted">
              <Badge variant={doctor?.dialMode === 'test' ? 'warning' : 'success'}>
                Dial mode: {(doctor?.dialMode || 'live').toUpperCase()}
              </Badge>
              <Badge variant={doctor?.dialGuardRemoved !== false ? 'success' : 'danger'}>
                Dial Guard removed: {doctor?.dialGuardRemoved !== false ? 'Yes' : 'No'}
              </Badge>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={() => void runServerDiagnostics()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Run Diagnostics
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {(doctor?.checks || []).map((chk) => (
            <div key={chk.id} className="rounded-xl border border-border bg-bg p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-text">
                  {renderIcon(chk.status)}
                  {chk.label}
                </span>
                <Badge variant={chk.status === 'pass' ? 'success' : chk.status === 'warn' ? 'warning' : 'danger'}>
                  {chk.status.toUpperCase()}
                </Badge>
              </div>
              <p className="font-mono text-[11px] text-text-muted break-all">{chk.detail}</p>
              {chk.fixHint && (
                <p className="rounded bg-warning-soft px-2 py-1 text-[11px] text-warning-fg">{chk.fixHint}</p>
              )}
            </div>
          ))}
        </div>

        {doctor?.webhookUrls && (
          <div className="rounded-xl border border-border bg-bg p-3 text-[11px] font-mono space-y-1">
            <p className="font-sans text-xs font-semibold text-text">Webhook URLs to Configure in VOBIZ Portal:</p>
            <p className="break-all">Answer URL: {doctor.webhookUrls.answer}</p>
            <p className="break-all">Ring URL: {doctor.webhookUrls.ring}</p>
            <p className="break-all">Hangup URL: {doctor.webhookUrls.hangup}</p>
            <p className="break-all">Recording URL: {doctor.webhookUrls.recording}</p>
          </div>
        )}
      </Card>

      {/* Test Any Number (Dry-Run Dial Policy Diagnostic) */}
      <Card className="p-5 space-y-3 text-xs">
        <div>
          <h3 className="text-base font-semibold text-text">Test Any Number (Dry-Run Policy Check)</h3>
          <p className="text-text-muted">
            Validates E.164 normalization, emergency short-code blocking, role permission, DND check, Caller ID DID, balance &amp; SIP status without placing a real call.
          </p>
        </div>
        <form onSubmit={handleDryRunTest} className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <input
            type="text"
            value={dryRunPhone}
            onChange={(e) => setDryRunPhone(e.target.value)}
            placeholder="Number (e.g. 9096878708 or 112)"
            className="min-h-[38px] rounded-lg border border-border bg-bg px-3 text-xs"
          />
          <select
            aria-label="Test role"
            value={dryRunRole}
            onChange={(e) => setDryRunRole(e.target.value)}
            className="min-h-[38px] rounded-lg border border-border bg-bg px-3 text-xs"
          >
            <option value="">Current User Role</option>
            <option value="Super Admin">Simulate: Super Admin</option>
            <option value="Employee">Simulate: Employee (Allocated Only)</option>
          </select>
          <input
            type="text"
            value={dryRunDncReason}
            onChange={(e) => setDryRunDncReason(e.target.value)}
            placeholder="Optional DND override reason"
            className="min-h-[38px] rounded-lg border border-border bg-bg px-3 text-xs"
          />
          <Button type="submit" size="sm" disabled={dryRunLoading || !dryRunPhone.trim()}>
            {dryRunLoading ? 'Testing...' : 'Test any number'}
          </Button>
        </form>

        {dryRunResult && (
          <div className="rounded-xl border border-border bg-bg p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant={dryRunResult.allowed ? 'success' : 'danger'}>
                  {dryRunResult.allowed ? 'ALLOWED' : 'BLOCKED'}
                </Badge>
                <span className="font-mono font-semibold text-text">
                  {dryRunResult.normalizedNumber || dryRunPhone}
                </span>
                <span className="text-text-muted">
                  (Role: {dryRunResult.testedRole}, Mode: {dryRunResult.dialMode.toUpperCase()})
                </span>
              </div>
              <span className="text-[11px] font-medium text-text">{dryRunResult.reason}</span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {dryRunResult.checks.map((c) => (
                <div key={c.name} className="flex items-center justify-between rounded border border-border bg-bg-surface px-2.5 py-1.5">
                  <span className="flex items-center gap-1.5 font-medium text-text">
                    {renderIcon(c.status)} {c.name}
                  </span>
                  <span className="text-[11px] text-text-muted">{c.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Last 10 Calls & Recording Validation Audit */}
      <Card className="p-5 space-y-3 text-xs">
        <h3 className="text-base font-semibold text-text">Last 10 Calls Telemetry &amp; Recording Audit</h3>
        {!doctor || doctor.last10Calls.length === 0 ? (
          <p className="text-text-muted">No call sessions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">Call UUID</th>
                  <th className="py-2 pr-3 font-medium">Source / Dir</th>
                  <th className="py-2 pr-3 font-medium">Caller ID → To</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Hangup Cause</th>
                  <th className="py-2 pr-3 font-medium">Talk Sec</th>
                  <th className="py-2 font-medium">Recording Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {doctor.last10Calls.map((c) => (
                  <tr key={c.callUuid}>
                    <td className="py-2 pr-3 font-mono text-[11px]">{c.callUuid.slice(0, 18)}</td>
                    <td className="py-2 pr-3 capitalize">{c.source} / {c.direction}</td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{c.from} → {c.maskedTo}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={c.status === 'completed' ? 'success' : c.status === 'failed' ? 'danger' : 'warning'}>
                        {c.status}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{c.hangupCause || '-'}</td>
                    <td className="py-2 pr-3 tabular-nums">{c.talkSeconds}s</td>
                    <td className="py-2">
                      <span title={c.recordingValidationError || undefined}>
                        <Badge
                          variant={
                            c.recordingStatus === 'ready'
                              ? 'success'
                              : c.recordingStatus === 'invalid'
                                ? 'danger'
                                : 'neutral'
                          }
                        >
                          {c.recordingStatus}
                        </Badge>
                      </span>
                      {c.recordingValidationError && (
                        <p className="mt-0.5 text-[10px] text-danger-fg">{c.recordingValidationError}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
