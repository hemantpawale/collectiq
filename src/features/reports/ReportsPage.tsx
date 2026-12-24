import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Download, Play, RotateCcw, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';

const REPORT_VIEWS = [
  { key: 'ftd', label: 'For the Day (FTD)', path: '/reports/ftd' },
  { key: 'flow', label: 'Flow Report', path: '/reports/flow' },
  { key: 'vintage', label: 'Vintage Report', path: '/reports/vintage' },
  { key: 'by-portfolio', label: 'By Portfolio', path: '/reports/by-portfolio' },
  { key: 'by-staff', label: 'By Staff', path: '/reports/by-staff' },
  { key: 'by-team', label: 'By Team', path: '/reports/by-team' },
  { key: 'fos', label: 'FOS Report', path: '/reports/fos' },
  { key: 'agent-performance', label: 'Agent Performance', path: '/reports/agent-performance' },
  { key: 'transcript', label: 'Transcript Report', path: '/reports/transcript' },
] as const;

function resolveReportKey(pathname: string): string {
  const found = REPORT_VIEWS.find((v) => pathname.endsWith(v.key));
  return found?.key || 'ftd';
}

export function ReportsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const isEmployee = user?.role === 'Employee' || user?.role === 'Agent' || user?.role === 'FOS';
  const activeKey = resolveReportKey(location.pathname);
  const today = new Date().toISOString().slice(0, 10);

  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [staffId, setStaffId] = useState('');
  const [team, setTeam] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [timezone, setTimezone] = useState('Asia/Kolkata');

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        type: activeKey,
        from: fromDate,
        to: toDate,
      });
      if (!isEmployee && staffId) params.set('staffId', staffId);
      if (!isEmployee && team) params.set('team', team);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiFetch<{
        rows: Record<string, unknown>[];
        timezone: string;
      }>(`/reports/v2?${params.toString()}`);
      setRows(res.rows);
      setTimezone(res.timezone || 'Asia/Kolkata');
      setStale(false);
    } catch (err) {
      addToast({
        title: 'Report query failed',
        description: err instanceof Error ? err.message : 'Invalid filters',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [activeKey, fromDate, toDate, isEmployee, staffId, team, search, addToast]);

  useEffect(() => {
    void fetchReport();
  }, [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDownload = async (format: 'csv' | 'xlsx') => {
    try {
      const params = new URLSearchParams({
        type: activeKey,
        from: fromDate,
        to: toDate,
        format,
      });
      if (!isEmployee && staffId) params.set('staffId', staffId);
      if (!isEmployee && team) params.set('team', team);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/reports/v2/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `solvance-report-${activeKey}-${fromDate}-to-${toDate}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      addToast({ title: `Downloaded ${format.toUpperCase()} report`, variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Download failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleClear = () => {
    setFromDate(today);
    setToDate(today);
    setStaffId('');
    setTeam('');
    setSearch('');
    setStale(true);
  };

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const activeMeta = REPORT_VIEWS.find((v) => v.key === activeKey);

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEmployee ? `My Report — ${activeMeta?.label || 'FTD'}` : `Reports — ${activeMeta?.label || 'FTD'}`}
        breadcrumbs={['Operations', isEmployee ? 'My Report' : 'Reports', activeMeta?.label || 'FTD']}
      />

      {/* Report Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {REPORT_VIEWS.map((v) => (
          <Button
            key={v.key}
            size="sm"
            variant={activeKey === v.key ? 'primary' : 'outline'}
            onClick={() => navigate(v.path)}
          >
            {v.label}
          </Button>
        ))}
      </div>

      {/* Filters & Actions */}
      <Card className="space-y-3 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">From Date (Inclusive)</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setStale(true);
              }}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">To Date (Inclusive)</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setStale(true);
              }}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            />
          </div>
          {!isEmployee && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-text-muted">Team Filter</label>
              <input
                type="text"
                value={team}
                onChange={(e) => {
                  setTeam(e.target.value);
                  setStale(true);
                }}
                placeholder="Team name..."
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted">Search</label>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setStale(true);
              }}
              placeholder="Filter rows..."
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-2.5 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-end gap-1.5">
            <Button size="sm" variant="outline" onClick={() => void fetchReport()}>
              <Search className="h-3.5 w-3.5" /> Search
            </Button>
            <Button size="sm" onClick={() => void fetchReport()}>
              <Play className="h-3.5 w-3.5" /> Generate Report
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleDownload('csv')}>
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleDownload('xlsx')}>
              <Download className="h-3.5 w-3.5" /> XLSX
            </Button>
            <Button size="sm" variant="ghost" onClick={handleClear}>
              <RotateCcw className="h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
          <span>
            Timezone: <strong className="text-text">{timezone}</strong> • Range: {fromDate} to {toDate} (inclusive)
          </span>
          {stale && <Badge variant="warning">Filters changed — click Generate Report to refresh</Badge>}
        </div>
      </Card>

      {/* Report Data Table */}
      <Card className="p-5">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No report data for selected filters"
            description="Adjust the date range or filters and click Generate Report."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  {columns.map((col) => (
                    <th key={col} className="py-2.5 pr-3 font-medium">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-bg-muted/40">
                    {columns.map((col) => (
                      <td key={col} className="py-2.5 pr-3">
                        {String(r[col] ?? '—')}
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
