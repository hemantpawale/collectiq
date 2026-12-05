import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Play, PhoneIncoming, PhoneOutgoing, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { apiFetch } from '@/services/api';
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
    totalTalkMin: number;
    avgCostInr: number;
  };
}

export function CallLogPage() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const [calls, setCalls] = useState<TelephonyCall[]>([]);
  const [report, setReport] = useState<TelephonyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [direction, setDirection] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [playingUuid, setPlayingUuid] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [callsRes, repRes] = await Promise.all([
        apiFetch<{ calls: TelephonyCall[] }>(
          `/telephony/calls?direction=${direction}&status=${status}&search=${encodeURIComponent(search)}`,
        ),
        apiFetch<TelephonyReport>('/telephony/reports'),
      ]);
      setCalls(callsRes.calls);
      setReport(repRes);
    } finally {
      setLoading(false);
    }
  }, [direction, status, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePlayRecording = async (callUuid: string) => {
    try {
      const res = await fetch(`/api/telephony/recordings/${encodeURIComponent(callUuid)}/stream`, {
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
      setPlayingUuid(callUuid);
    } catch (err) {
      addToast({
        title: 'Playback blocked',
        description: err instanceof Error ? err.message : 'Permission denied',
        variant: 'error',
      });
    }
  };

  const handleDownloadRecording = async (callUuid: string) => {
    try {
      const res = await fetch(
        `/api/telephony/recordings/${encodeURIComponent(callUuid)}/stream?download=1`,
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
      a.download = `${callUuid}.${ext}`;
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
    <div className="space-y-6">
      <PageHeader
        title="Call Logs & Recordings"
        breadcrumbs={['Telephony', 'Call Logs']}
        onRefresh={() => void load()}
        refreshing={loading}
      />

      {report && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Total Calls', value: report.summary.totalCalls },
            { label: 'Connect Rate', value: `${report.summary.connectRatePct}%` },
            { label: 'Missed Rate', value: `${report.summary.missedRatePct}%` },
            { label: 'Avg Handle Time', value: `${report.summary.avgHandleTimeSec}s` },
            { label: 'Total Talk Time', value: `${report.summary.totalTalkMin}m` },
            { label: 'Avg Cost / Call', value: `₹${report.summary.avgCostInr}` },
          ].map((stat) => (
            <Card key={stat.label} className="p-3.5">
              <p className="text-[11px] text-text-muted">{stat.label}</p>
              <p className="mt-1 text-lg font-bold text-text">{stat.value}</p>
            </Card>
          ))}
        </div>
      )}

      {playingUuid && audioUrl && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/30 p-4">
          <div className="text-xs">
            <p className="font-semibold text-text">Playing Recording: {playingUuid}</p>
            <p className="text-text-muted">Access logged in immutable compliance audit trail.</p>
          </div>
          <audio controls autoPlay src={audioUrl} className="h-9 max-w-xs" />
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
                    <td className="py-3 pr-3 tabular-nums">{c.talkSeconds ?? c.durationSec}s</td>
                    <td className="py-3 text-right">
                      {c.recordingReady ? (
                        <div className="inline-flex gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handlePlayRecording(c.callUuid)}
                          >
                            <Play className="h-3 w-3" /> Play
                          </Button>
                          {(user?.role === 'Super Admin' ||
                            user?.role === 'Agency Admin' ||
                            user?.role === 'Employee' ||
                            user?.role === 'Admin' ||
                            user?.role === 'Agent') && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleDownloadRecording(c.callUuid)}
                              title="Download Recording"
                              aria-label={`Download recording ${c.callUuid}`}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      ) : c.recordingStatus === 'invalid' ? (
                        <span title={c.recordingValidationError || 'Invalid recording'}>
                          <Badge variant="danger">Invalid</Badge>
                        </span>
                      ) : c.recordingStatus === 'processing' ? (
                        <Badge variant="warning">Processing...</Badge>
                      ) : (
                        <span className="text-[11px] text-text-muted">Not recorded</span>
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
