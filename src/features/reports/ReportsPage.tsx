import { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { exportToCsv, exportToExcel, exportToPdf } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';

type ReportType = 'dpd-summary' | 'agent-performance' | 'payments' | 'calling-report';

export function ReportsPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [reportType, setReportType] = useState<ReportType>('calling-report');
  const [preset, setPreset] = useState<'today' | '7d' | '30d'>('30d');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);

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
                    {columns.map((c) => (
                      <td key={c} className="py-2.5 pr-3">
                        {String(row[c] ?? '')}
                      </td>
                    ))}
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
