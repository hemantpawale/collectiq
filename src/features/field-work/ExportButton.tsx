import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2, RefreshCw } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { FieldVisitExportJob } from '@/types';

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  return match?.[1]?.trim() || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ExportButton({
  totalRows,
  queryString,
  onJobCreated,
}: {
  totalRows: number;
  queryString: string;
  onJobCreated?: () => void;
}) {
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [asyncModalJob, setAsyncModalJob] = useState<{ jobId: string; status: string; downloadUrl?: string | null } | null>(null);
  const [errorBanner, setErrorBanner] = useState<{ message: string; format: 'csv' | 'xlsx' } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!asyncModalJob || asyncModalJob.status !== 'processing') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{ job: FieldVisitExportJob }>(`/agency/exports/${asyncModalJob.jobId}`);
        if (res.job.status === 'ready') {
          setAsyncModalJob({ jobId: res.job.id, status: 'ready', downloadUrl: res.job.downloadUrl });
          onJobCreated?.();
        } else if (res.job.status === 'failed') {
          setAsyncModalJob({ jobId: res.job.id, status: 'failed' });
        }
      } catch {
        // retry on next tick
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [asyncModalJob, onJobCreated]);

  const runExport = async (format: 'csv' | 'xlsx') => {
    setMenuOpen(false);
    setErrorBanner(null);
    if (totalRows === 0) {
      addToast({ title: "No rows match the current filters, so there's nothing to export.", variant: 'warning' });
      return;
    }
    setExporting(format);
    try {
      const qs = queryString ? `${queryString}&format=${format}` : `format=${format}`;
      const res = await fetch(`${API_BASE}/agency/field-visits/export?${qs}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });

      if (res.status === 202) {
        const data = (await res.json()) as { jobId: string };
        setAsyncModalJob({ jobId: data.jobId, status: 'processing' });
        onJobCreated?.();
        return;
      }

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string; code?: string; retryAfterMinutes?: number };
        if (res.status === 429) {
          addToast({
            title: `You've reached the export limit. Try again in ${errBody.retryAfterMinutes || 60} minutes.`,
            variant: 'error',
          });
          return;
        }
        if (errBody.code === 'NO_ROWS_TO_EXPORT') {
          addToast({ title: "No rows match the current filters, so there's nothing to export.", variant: 'warning' });
          return;
        }
        setErrorBanner({ message: errBody.error || 'Export could not be generated. Please retry.', format });
        return;
      }

      const blob = await res.blob();
      const filename = parseFilenameFromDisposition(
        res.headers.get('Content-Disposition'),
        `field-visits.${format}`,
      );
      triggerBlobDownload(blob, filename);
      onJobCreated?.();
      addToast({ title: `Exported ${totalRows.toLocaleString()} rows (${format.toUpperCase()})`, variant: 'success' });
    } catch {
      setErrorBanner({ message: 'Network error while generating export. Please retry.', format });
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="relative flex flex-col items-end gap-1.5" ref={menuRef}>
      <div className="sr-only" aria-live="polite">
        {exporting ? `Generating ${exporting.toUpperCase()} export for ${totalRows} rows` : ''}
      </div>

      <div className="inline-flex rounded-control shadow-sm">
        <Button
          type="button"
          size="sm"
          disabled={Boolean(exporting) || totalRows === 0}
          onClick={() => void runExport('csv')}
          className="rounded-r-none border-r border-white/20"
          aria-label={`Export ${totalRows.toLocaleString()} rows as CSV`}
        >
          {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          {exporting ? 'Exporting...' : `Export ${totalRows.toLocaleString()} rows`}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={Boolean(exporting) || totalRows === 0}
          onClick={() => setMenuOpen((v) => !v)}
          className="rounded-l-none px-2"
          aria-label="More export formats"
          aria-expanded={menuOpen}
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </div>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-10 z-30 w-52 rounded-xl border border-border bg-bg-surface p-1.5 text-xs shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void runExport('csv')}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-text hover:bg-bg-muted"
          >
            <FileText className="h-3.5 w-3.5 text-primary" />
            Download CSV (.csv)
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void runExport('xlsx')}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-text hover:bg-bg-muted"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-success" />
            Download Excel (.xlsx)
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-soft px-2.5 py-1 text-[11px] text-danger-fg">
          <span>{errorBanner.message}</span>
          <Button size="sm" variant="outline" onClick={() => void runExport(errorBanner.format)}>
            <RefreshCw className="h-3 w-3" /> Retry
          </Button>
        </div>
      )}

      {asyncModalJob && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <Card className="w-full max-w-md space-y-3 p-5 text-xs">
            <h3 className="text-sm font-bold text-text">Large Export Job</h3>
            {asyncModalJob.status === 'processing' && (
              <p className="flex items-center gap-2 text-text-muted">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Your export is being prepared. We&apos;ll notify you when it&apos;s ready, and it will stay in the Exports panel for 7 days.
              </p>
            )}
            {asyncModalJob.status === 'ready' && (
              <div className="space-y-2">
                <p className="font-medium text-success-fg">Your export is ready for download!</p>
                {asyncModalJob.downloadUrl && (
                  <a
                    href={`${API_BASE.replace(/\/api$/, '')}${asyncModalJob.downloadUrl}`}
                    download
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 font-medium text-white"
                  >
                    <Download className="h-3.5 w-3.5" /> Download File
                  </a>
                )}
              </div>
            )}
            {asyncModalJob.status === 'failed' && (
              <p className="text-danger-fg">Export job failed. Please retry from the Exports panel.</p>
            )}
            <div className="flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setAsyncModalJob(null)}>
                Close
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

export function ExportsPanel({
  refreshTick,
}: {
  refreshTick: number;
}) {
  const [exportsList, setExportsList] = useState<FieldVisitExportJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ exports: FieldVisitExportJob[] }>('/agency/exports');
      setExportsList(res.exports);
    } catch {
      setError('Unable to load export history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshTick]);

  return (
    <Card className="space-y-3 p-4 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-text">Recent Field Visit Exports (7-Day Retention)</h3>
          <p className="text-[11px] text-text-muted">Private, signed downloads generated server-side.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          <RefreshCw className="h-3 w-3" /> Refresh
        </Button>
      </div>

      {loading ? (
        <p className="py-3 text-text-muted">Loading exports...</p>
      ) : error ? (
        <div className="flex items-center justify-between rounded-lg bg-danger-soft p-2.5 text-danger-fg">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
        </div>
      ) : exportsList.length === 0 ? (
        <p className="py-3 text-text-muted">No exports generated in the last 7 days.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3">Format</th>
                <th className="py-2 pr-3">Filters</th>
                <th className="py-2 pr-3">Rows</th>
                <th className="py-2 pr-3">Created</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {exportsList.map((ex) => (
                <tr key={ex.id}>
                  <td className="py-2 pr-3 font-mono uppercase">{ex.format}</td>
                  <td className="py-2 pr-3 text-text-muted">{ex.filtersSummary || 'All'}</td>
                  <td className="py-2 pr-3 font-mono">{ex.rowCount.toLocaleString()}</td>
                  <td className="py-2 pr-3 font-mono">{ex.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="py-2 pr-3">
                    <Badge variant={ex.status === 'ready' ? 'success' : ex.status === 'failed' ? 'danger' : 'warning'}>
                      {ex.status}
                    </Badge>
                  </td>
                  <td className="py-2 text-right">
                    {ex.status === 'ready' && ex.downloadUrl ? (
                      <a
                        href={`${API_BASE.replace(/\/api$/, '')}${ex.downloadUrl}`}
                        download={ex.fileName}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 font-medium text-primary hover:bg-bg-muted"
                      >
                        <Download className="h-3 w-3" /> Download
                      </a>
                    ) : ex.status === 'failed' ? (
                      <span className="text-danger-fg">{ex.errorMessage || 'Failed'}</span>
                    ) : (
                      <span className="text-text-muted">Processing...</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
