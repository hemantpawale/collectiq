import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Phone,
  Play,
  Square,
  X,
} from 'lucide-react';
import { useAppMode } from '@/hooks/useAppMode';
import { ResponsiveCardList } from '@/components/mobile/ResponsiveCardList';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { exportToCsv, exportToExcel, exportToPdf } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';

interface ReportCallDetail {
  id: string;
  callUuid: string;
  direction: string;
  status: string;
  customerName?: string;
  accountNumber?: string;
  agentName?: string;
  durationSec?: number;
  disposition?: string;
  costInr?: number;
  notes?: string;
  startedAt?: string;
  recordingReady?: boolean;
}

type ReportType = 'dpd-summary' | 'agent-performance' | 'payments' | 'calling-report';

export function ReportsPage() {
  const { isMobileApp } = useAppMode();
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);
  const [reportType, setReportType] = useState<ReportType>('calling-report');
  const [preset, setPreset] = useState<'today' | '7d' | '30d'>('30d');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRow, setSelectedRow] = useState<Record<string, unknown> | null>(null);
  const [callDetail, setCallDetail] = useState<ReportCallDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playingAudio, setPlayingAudio] = useState(false);

  const load = async (type = reportType, p = preset) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ rows: Record<string, unknown>[] }>(`/reports?type=${type}&preset=${p}`);
      setRows(res.rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(reportType, preset);
  }, [reportType, preset]);

  const columns = rows.length ? Object.keys(rows[0]).slice(0, 11) : [];

  const openCallDetails = async (row: Record<string, unknown>) => {
    const callUuid = String(row.CallUuid ?? row.callUuid ?? '');
    if (!callUuid) return;
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setPlayingAudio(false);
    setSelectedRow(row);
    setCallDetail(null);
    setLoadingDetail(true);
    try {
      const res = await apiFetch<{ calls: ReportCallDetail[] }>(
        `/call-logs?search=${encodeURIComponent(callUuid)}`,
      );
      const matched =
        res.calls.find((c) => c.callUuid === callUuid) || res.calls[0] || null;
      setCallDetail(matched);
    } catch {
      // fall back to report row details
    } finally {
      setLoadingDetail(false);
    }
  };

  const closeCallDetails = () => {
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setPlayingAudio(false);
    setSelectedRow(null);
    setCallDetail(null);
  };

  const handleTogglePlay = async () => {
    if (!callDetail) return;
    if (playingAudio) {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
      setPlayingAudio(false);
      return;
    }
    try {
      const res = await fetch(`/api/call-logs/${encodeURIComponent(callDetail.id)}/recording`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Recording not available');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      setPlayingAudio(true);
    } catch (err) {
      addToast({
        title: 'Unable to play recording',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  const handleDownloadRecording = async () => {
    if (!callDetail) return;
    try {
      const res = await fetch(
        `/api/call-logs/${encodeURIComponent(callDetail.id)}/recording?download=1`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${callDetail.callUuid}.mp3`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      addToast({
        title: 'Download failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Report Builder & Exports"
        breadcrumbs={['Operations', 'Reports']}
        onRefresh={() => void load(reportType, preset)}
        refreshing={loading}
      />

      <Card data-tour="reports-controls" className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Report Dataset</label>
              <select
                aria-label="Report dataset"
                value={reportType}
                onChange={(e) => setReportType(e.target.value as ReportType)}
                className="min-h-[44px] rounded-control border border-border bg-bg-surface px-3 text-sm"
              >
                <option value="calling-report">Calling Report (Calls, Remarks &amp; Recording)</option>
                <option value="dpd-summary">Account DPD Summary</option>
                <option value="agent-performance">Agent Performance</option>
                <option value="payments">Payments Ledger</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Date Preset</label>
              <div className="inline-flex rounded-control border border-border bg-bg p-1">
                {(['today', '7d', '30d'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPreset(p)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-medium ${
                      preset === p ? 'bg-primary text-primary-foreground' : 'text-text-secondary'
                    }`}
                  >
                    {p === 'today' ? 'Today' : p === '7d' ? 'Last 7d' : 'Last 30d'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                exportToCsv(rows, `solvance-${reportType}-${preset}`);
                addToast({ title: 'CSV exported', variant: 'success' });
              }}
            >
              <FileDown className="h-4 w-4" />
              CSV
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                exportToExcel(rows, `solvance-${reportType}-${preset}`, reportType);
                addToast({ title: 'XLSX exported', variant: 'success' });
              }}
            >
              <FileSpreadsheet className="h-4 w-4 text-success-fg" />
              XLSX
            </Button>
            <Button
              onClick={() => {
                exportToPdf(rows, `${reportType} (${preset})`, `solvance-${reportType}-${preset}`);
                addToast({ title: 'PDF exported', variant: 'success' });
              }}
            >
              <FileText className="h-4 w-4" />
              PDF
            </Button>
          </div>
        </div>
      </Card>

      <Card data-tour="reports-controls" className="p-5">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : isMobileApp ? (
          <ResponsiveCardList
            emptyText="No report rows found"
            items={rows.slice(0, 20).map((row, idx) => {
              const callUuid = String(row.CallUuid ?? row.callUuid ?? '');
              const primary = callUuid || String(Object.values(row)[0] ?? `Row ${idx + 1}`);
              const secondary = callUuid
                ? `${String(row.CustomerName ?? 'Caller')} • ${String(row.AgentName ?? 'Agent')} • ${String(row.DurationSec ?? 0)}s`
                : Object.entries(row)
                    .slice(1, 4)
                    .map(([k, v]) => `${k}: ${String(v ?? '-')}`)
                    .join(' • ');
              const statusVal = String(row.Recording ?? row.Status ?? '');
              return {
                id: `${primary}-${idx}`,
                primary,
                secondary,
                meta: row.StartedAt ? String(row.StartedAt) : undefined,
                status: statusVal || undefined,
                statusVariant: statusVal === 'Recorded' ? 'success' : 'neutral',
                onClick: callUuid ? () => void openCallDetails(row) : undefined,
              };
            })}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  {columns.map((c) => (
                    <th key={c} className="py-2.5 pr-3 font-medium capitalize">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.slice(0, 20).map((row, idx) => (
                  <tr key={idx} className="hover:bg-bg-muted/50">
                    {columns.map((c) => {
                      const val = String(row[c] ?? '');
                      const isCallUuid = c === 'CallUuid' || c === 'callUuid';
                      return (
                        <td key={c} className="py-2.5 pr-3">
                          {isCallUuid && val ? (
                            <button
                              type="button"
                              onClick={() => void openCallDetails(row)}
                              className="font-mono text-left font-semibold text-primary hover:underline"
                            >
                              {val}
                            </button>
                          ) : (
                            val
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Separate Call Details Modal */}
      {selectedRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Call Details"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl rounded-2xl border border-border bg-bg-surface p-6 shadow-elevated space-y-4">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Phone className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-text">Call Details</h2>
                  <p className="font-mono text-[11px] text-text-muted">
                    {String(selectedRow.CallUuid ?? selectedRow.callUuid ?? '')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close call details"
                onClick={closeCallDetails}
                className="rounded-lg p-1.5 text-text-muted hover:bg-bg-muted hover:text-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingDetail ? (
              <div className="flex items-center justify-center py-8 text-xs text-text-muted gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Loading full call details...
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-bg p-4 sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] text-text-muted">Started At</p>
                    <p className="mt-0.5 font-semibold text-text">
                      {String(selectedRow.StartedAt || callDetail?.startedAt || '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Direction</p>
                    <p className="mt-0.5 font-semibold uppercase text-text">
                      {String(selectedRow.Direction || callDetail?.direction || '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Status</p>
                    <div className="mt-0.5">
                      <Badge
                        variant={
                          String(selectedRow.Status || callDetail?.status) === 'completed'
                            ? 'success'
                            : 'warning'
                        }
                      >
                        {String(selectedRow.Status || callDetail?.status || '-')}
                      </Badge>
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Customer</p>
                    <p className="mt-0.5 font-semibold text-text">
                      {String(selectedRow.CustomerName || callDetail?.customerName || 'N/A')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Account #</p>
                    {String(selectedRow.AccountNumber || callDetail?.accountNumber || 'N/A') !==
                    'N/A' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const ac = String(
                            selectedRow.AccountNumber || callDetail?.accountNumber,
                          );
                          closeCallDetails();
                          navigate(`/search-ac?q=${encodeURIComponent(ac)}`);
                        }}
                        className="mt-0.5 font-semibold text-primary hover:underline"
                      >
                        {String(selectedRow.AccountNumber || callDetail?.accountNumber)}
                      </button>
                    ) : (
                      <p className="mt-0.5 font-semibold text-text">N/A</p>
                    )}
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Agent</p>
                    <p className="mt-0.5 font-semibold text-text">
                      {String(selectedRow.AgentName || callDetail?.agentName || '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Duration</p>
                    <p className="mt-0.5 font-semibold text-text">
                      {String(selectedRow.DurationSec ?? callDetail?.durationSec ?? 0)}s
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Disposition</p>
                    <p className="mt-0.5 font-semibold text-text">
                      {String(selectedRow.Disposition || callDetail?.disposition || 'PENDING')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Cost</p>
                    <p className="mt-0.5 font-semibold text-text">
                      ₹{Number(callDetail?.costInr ?? 0).toFixed(2)}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-muted">Remarks / Wrap-up Notes</p>
                  <p className="mt-1 text-xs text-text">
                    {callDetail?.notes || String(selectedRow.Remarks || 'No remarks logged')}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-bg-surface p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-text-muted">Call Recording</p>
                      <p className="text-xs font-semibold text-text">
                        {String(selectedRow.Recording || (callDetail?.recordingReady ? 'Recorded' : 'Pending'))}
                      </p>
                    </div>
                    {callDetail?.recordingReady && (
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="outline" onClick={() => void handleTogglePlay()}>
                          {playingAudio ? (
                            <>
                              <Square className="h-3.5 w-3.5" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              Play
                            </>
                          )}
                        </Button>
                        <Button size="sm" onClick={() => void handleDownloadRecording()}>
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </Button>
                      </div>
                    )}
                  </div>
                  {playingAudio && audioUrl && (
                    <audio controls autoPlay src={audioUrl} className="w-full h-9" />
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-border pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const uuid = String(selectedRow.CallUuid ?? selectedRow.callUuid ?? '');
                  closeCallDetails();
                  navigate(`/call-logs?search=${encodeURIComponent(uuid)}`);
                }}
              >
                Open in Call Logs
              </Button>
              <Button size="sm" onClick={closeCallDetails}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
