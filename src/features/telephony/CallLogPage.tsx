import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  PhoneIncoming,
  PhoneOutgoing,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
} from 'lucide-react';
import { useAppMode } from '@/hooks/useAppMode';
import { ResponsiveCardList } from '@/components/mobile/ResponsiveCardList';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { TelephonyCall } from '@/store/useTelephonyStore';
import { exportToCsv, exportToExcel, exportToPdf } from '@/lib/utils';

interface TelephonyReport {
  summary: {
    totalCalls: number;
    connectRatePct: number;
    missedRatePct: number;
    avgHandleTimeSec: number;
    totalTalkSec?: number;
    totalTalkMin: number;
    avgCostInr: number;
  };
}

function isProcessingTimedOut(call: TelephonyCall): boolean {
  const st = call.recordingStatus;
  if (st !== 'pending' && st !== 'processing') return false;
  const ref = call.endedAt || call.startedAt;
  const ms = ref ? Date.parse(ref) : NaN;
  return Number.isFinite(ms) && Date.now() - ms > 30 * 60 * 1000;
}

function getEffectiveRecordingStatus(call: TelephonyCall): 'pending' | 'processing' | 'available' | 'failed' | 'not_recorded' {
  if (call.recordingReady || call.recordingStatus === 'available' || call.recordingStatus === 'ready') {
    return 'available';
  }
  if (call.recordingStatus === 'failed' || call.recordingStatus === 'invalid') {
    return 'failed';
  }
  if (call.recordingStatus === 'pending' || call.recordingStatus === 'processing') {
    return isProcessingTimedOut(call) ? 'failed' : call.recordingStatus;
  }
  return 'not_recorded';
}

export function CallLogPage() {
  const { isMobileApp } = useAppMode();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const [calls, setCalls] = useState<TelephonyCall[]>([]);
  const [report, setReport] = useState<TelephonyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [direction, setDirection] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setLoadError(null);
    try {
      const [callsRes, repRes] = await Promise.all([
        apiFetch<{ calls: TelephonyCall[] }>(
          `/telephony/calls?direction=${direction}&status=${status}&search=${encodeURIComponent(search)}`,
        ),
        apiFetch<TelephonyReport>('/telephony/reports'),
      ]);
      setCalls(callsRes.calls);
      setReport(repRes);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load call logs');
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [direction, status, search]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const socket = getSocket();
    const refreshSilent = () => {
      void load({ silent: true });
    };
    socket.on('call:updated', refreshSilent);
    socket.on('call:ended', refreshSilent);
    socket.on('call:recording_ready', refreshSilent);
    return () => {
      socket.off('call:updated', refreshSilent);
      socket.off('call:ended', refreshSilent);
      socket.off('call:recording_ready', refreshSilent);
    };
  }, [load]);

  // Auto-poll every 10s ONLY while any visible row is pending/processing
  const hasProcessingRows = calls.some((c) => {
    const st = getEffectiveRecordingStatus(c);
    return st === 'pending' || st === 'processing';
  });

  useEffect(() => {
    if (!hasProcessingRows) return;
    const timer = setInterval(() => {
      void load({ silent: true });
    }, 10_000);
    return () => clearInterval(timer);
  }, [hasProcessingRows, load]);

  const handleSyncFromVobiz = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced: number; updated: number; imported?: number; recordingsFetched?: number }>(
        '/call-logs/sync',
        { method: 'POST', body: JSON.stringify({}) },
      );
      addToast({
        title: 'Synced from VOBIZ',
        description: `Checked ${res.synced} CDRs, updated ${res.updated}, imported ${res.imported || 0}, fetched ${res.recordingsFetched || 0} recordings.`,
        variant: 'success',
      });
      await load();
    } catch (err) {
      addToast({
        title: 'Sync failed',
        description: err instanceof Error ? err.message : 'Unable to sync VOBIZ CDRs',
        variant: 'error',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleRetryRecording = async (call: TelephonyCall) => {
    setRetryingId(call.id);
    try {
      const res = await apiFetch<{ call: TelephonyCall }>(
        `/call-logs/${encodeURIComponent(call.id)}/recording/retry`,
        { method: 'POST' },
      );
      const updated = res.call;
      if (updated.recordingReady || updated.recordingStatus === 'available') {
        addToast({ title: 'Recording recovered from VOBIZ', variant: 'success' });
      } else {
        addToast({
          title: 'Recording still unavailable',
          description: updated.lastError || 'Check Call Doctor or VOBIZ dashboard.',
          variant: 'warning',
        });
      }
      await load({ silent: true });
    } catch (err) {
      addToast({
        title: 'Retry failed',
        description: err instanceof Error ? err.message : 'Retry failed',
        variant: 'error',
      });
    } finally {
      setRetryingId(null);
    }
  };

  const handlePlayRecording = async (call: TelephonyCall) => {
    if (playingId === call.id) {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
      setPlayingId(null);
      return;
    }
    try {
      const res = await fetch(`/api/call-logs/${encodeURIComponent(call.id)}/recording`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Unable to load recording');
      }
      const blob = await res.blob();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      setPlayingId(call.id);
    } catch (err) {
      addToast({
        title: 'Playback blocked',
        description: err instanceof Error ? err.message : 'Permission denied',
        variant: 'error',
      });
    }
  };

  const handleDownloadRecording = async (call: TelephonyCall) => {
    try {
      const res = await fetch(
        `/api/call-logs/${encodeURIComponent(call.id)}/recording?download=1`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Unable to download recording');
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const ext = ct.includes('mpeg') || ct.includes('mp3') ? 'mp3' : ct.includes('ogg') ? 'ogg' : 'wav';
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${call.callUuid}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      addToast({
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Permission denied',
        variant: 'error',
      });
    }
  };

  const exportRows = calls.map((c) => ({
    CallUUID: c.callUuid,
    Direction: c.direction,
    From: c.maskedFrom,
    To: c.maskedTo,
    Account: c.accountNumber || '-',
    Customer: c.customerName || '-',
    Agent: c.agentName || '-',
    Status: c.status,
    Disposition: c.disposition || '-',
    DurationSec: c.durationSec,
    CostINR: c.costInr,
    StartedAt: c.startedAt,
  }));

  return (
    <div data-tour="call-logs-table" className="space-y-6">
      <PageHeader
        title="Call Logs & Recordings"
        breadcrumbs={['Telephony', 'Call Logs']}
        onRefresh={() => void load()}
        refreshing={loading}
        actions={
          (user?.role === 'Super Admin' || user?.role === 'Admin' || user?.role === 'Manager') ? (
            <Button size="sm" variant="outline" onClick={() => void handleSyncFromVobiz()} disabled={syncing}>
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync from Vobiz'}
            </Button>
          ) : undefined
        }
      />

      {report && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Total Calls', value: report.summary.totalCalls },
            { label: 'Connect Rate', value: `${report.summary.connectRatePct}%` },
            { label: 'Missed Rate', value: `${report.summary.missedRatePct}%` },
            { label: 'Avg Handle Time', value: `${report.summary.avgHandleTimeSec}s` },
            {
              label: 'Total Talk Time',
              value:
                typeof report.summary.totalTalkSec === 'number' && report.summary.totalTalkSec < 60
                  ? `${report.summary.totalTalkSec}s`
                  : `${report.summary.totalTalkMin}m`,
            },
            { label: 'Avg Cost / Call', value: `₹${report.summary.avgCostInr}` },
          ].map((stat) => (
            <Card key={stat.label} className="p-3.5">
              <p className="text-[11px] text-text-muted">{stat.label}</p>
              <p className="mt-1 text-lg font-bold text-text">{stat.value}</p>
            </Card>
          ))}
        </div>
      )}

      {loadError && (
        <Card className="border-danger/30 bg-danger-soft p-3 text-xs text-danger-fg flex items-center justify-between">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </Card>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter direction"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="all">All Directions</option>
              <option value="outbound">Outbound</option>
              <option value="inbound">Inbound</option>
            </select>
            <select
              aria-label="Filter call status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="no_answer">No Answer</option>
              <option value="busy">Busy</option>
              <option value="failed">Failed</option>
              <option value="rejected">Rejected</option>
              <option value="missed">Missed</option>
              <option value="in-progress">In Progress</option>
              <option value="ringing">Ringing</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-text-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search account, agent..."
                className="min-h-[40px] rounded-control border border-border bg-bg-surface pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => exportToCsv(exportRows, 'solvance-call-logs')}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportToExcel(exportRows, 'solvance-call-logs', 'CallLogs')}>
              <FileSpreadsheet className="h-3.5 w-3.5 text-success-fg" /> XLSX
            </Button>
            <Button size="sm" onClick={() => exportToPdf(exportRows, 'Call Logs & Recordings', 'solvance-call-logs')}>
              <FileText className="h-3.5 w-3.5" /> PDF
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : calls.length === 0 ? (
          <EmptyState
            title="No call logs yet"
            description="Your outbound and inbound call recordings and wrap-up dispositions will appear here."
            action={
              <Button
                size="sm"
                onClick={() => useTelephonyStore.getState().setSoftphoneOpen(true)}
              >
                Open Softphone to Make Your First Call
              </Button>
            }
          />
        ) : isMobileApp ? (
          <ResponsiveCardList
            emptyText="No call logs yet"
            items={calls.map((c) => ({
              id: c.id,
              primary: `${c.customerName || c.maskedTo || c.maskedFrom} (${c.direction.toUpperCase()})`,
              secondary: `${c.agentName || 'Agent'} • ${c.durationSec}s • ${c.disposition || 'PENDING'}`,
              meta: c.startedAt,
              status: c.recordingReady ? 'Recorded' : c.status,
              statusVariant: c.recordingReady ? 'success' : c.status === 'completed' ? 'info' : 'warning',
              onClick: c.recordingReady ? () => void handlePlayRecording(c) : undefined,
            }))}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Direction</th>
                  <th className="py-2.5 pr-3 font-medium">From / To</th>
                  <th className="py-2.5 pr-3 font-medium">Account / Customer</th>
                  <th className="py-2.5 pr-3 font-medium">Agent</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 pr-3 font-medium">Disposition</th>
                  <th className="py-2.5 pr-3 font-medium">Duration</th>
                  <th className="py-2.5 text-right font-medium">Recording</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-bg-muted/50">
                    <td className="py-3 pr-3">
                      <span className="inline-flex items-center gap-1 capitalize">
                        {c.direction === 'inbound' ? (
                          <PhoneIncoming className="h-3.5 w-3.5 text-success-fg" />
                        ) : (
                          <PhoneOutgoing className="h-3.5 w-3.5 text-primary" />
                        )}
                        {c.direction}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px]">
                      {c.direction === 'inbound' ? c.maskedFrom : c.maskedTo}
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-text">
                        {c.customerName || (c.direction === 'inbound' ? c.maskedFrom : c.maskedTo)}
                      </p>
                      <p className="text-[11px] text-text-muted">
                        {c.accountNumber || (c.direction === 'inbound' ? c.from : c.to)}
                      </p>
                    </td>
                    <td className="py-3 pr-3">{c.agentName || '-'}</td>
                    <td className="py-3 pr-3">
                      <Badge
                        variant={
                          c.status === 'completed'
                            ? 'success'
                            : c.status === 'missed' || c.status === 'failed' || c.status === 'rejected'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {c.status}
                      </Badge>
                    </td>
                    <td className="py-3 pr-3">{c.disposition || '-'}</td>
                    <td className="py-3 pr-3 tabular-nums">{c.billableSeconds ?? c.talkSeconds ?? c.durationSec}s</td>
                    <td className="py-3 text-right">
                      {(() => {
                        const recStatus = getEffectiveRecordingStatus(c);
                        const canDownload =
                          user?.role === 'Super Admin' ||
                          user?.role === 'Agency Admin' ||
                          user?.role === 'Employee' ||
                          user?.role === 'Admin' ||
                          user?.role === 'Agent';
                        if (recStatus === 'available') {
                          const isPlaying = playingId === c.id && Boolean(audioUrl);
                          return (
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void handlePlayRecording(c)}
                                >
                                  {isPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                                  {isPlaying ? 'Stop' : 'Play'}
                                </Button>
                                {typeof c.recordingDuration === 'number' && c.recordingDuration > 0 && (
                                  <span className="text-[11px] text-text-muted tabular-nums">
                                    {c.recordingDuration}s
                                  </span>
                                )}
                                {canDownload && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleDownloadRecording(c)}
                                    title="Download Recording"
                                    aria-label={`Download recording ${c.callUuid}`}
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                              {isPlaying && audioUrl && (
                                <audio controls autoPlay src={audioUrl} className="h-8 w-56" />
                              )}
                            </div>
                          );
                        }
                        if (recStatus === 'failed') {
                          return (
                            <div className="inline-flex items-center gap-1.5" title={c.lastError || c.recordingValidationError || 'Recording fetch failed'}>
                              <Badge variant="danger">Failed</Badge>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={retryingId === c.id}
                                onClick={() => void handleRetryRecording(c)}
                              >
                                <RotateCcw className={`h-3 w-3 ${retryingId === c.id ? 'animate-spin' : ''}`} />
                                Retry
                              </Button>
                            </div>
                          );
                        }
                        if (recStatus === 'pending' || recStatus === 'processing') {
                          return (
                            <Badge variant="warning">
                              <Loader2 className="h-3 w-3 animate-spin" /> Processing...
                            </Badge>
                          );
                        }
                        return <span className="text-[11px] text-text-muted">No recording</span>;
                      })()}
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
