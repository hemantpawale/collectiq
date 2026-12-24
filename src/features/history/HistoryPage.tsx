import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';

const HISTORY_VIEWS = [
  { key: '01_log_history', label: '01 Log History' },
  { key: '02_call_history', label: '02 Call History' },
  { key: '03_call_history_details', label: '03 Call History Details' },
  { key: '04_dialed_responses', label: '04 Dialed Responses' },
  { key: '05_all_calls_history', label: '05 All Calls History' },
  { key: '06_incoming_sip_call', label: '06 Incoming SIP Call' },
  { key: '07_inbound_calls', label: '07 Inbound Calls' },
  { key: '08_paid_history', label: '08 Paid History' },
  { key: '09_settlement_history', label: '09 Settlement History' },
  { key: '10_ptp_history', label: '10 PTP History' },
  { key: '11_cbk_history', label: '11 CBK History' },
  { key: '12_trace_history', label: '12 Trace History' },
  { key: '13_allocation_history', label: '13 Allocation History' },
  { key: '14_user_activities', label: '14 User Activities' },
  { key: '15_dialer_history', label: '15 Dialer History' },
  { key: '16_dialer_logs', label: '16 Dialer Logs' },
  { key: '17_dialer_responses', label: '17 Dialer Responses' },
] as const;

function resolveViewKey(pathname: string): string {
  const seg = pathname.split('/').pop() || '';
  const match = HISTORY_VIEWS.find((v) => v.key === seg);
  return match?.key || '01_log_history';
}

export function HistoryPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const addToast = useUIStore((s) => s.addToast);

  const isEmployee = user?.role === 'Employee' || user?.role === 'Agent' || user?.role === 'FOS';
  const viewKey = resolveViewKey(location.pathname);

  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50 | 100>(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [exportScope, setExportScope] = useState<'page' | 'all'>('page');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        view: viewKey,
        page: String(page),
        pageSize: String(pageSize),
        sortDir,
      });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiFetch<{
        rows: Record<string, unknown>[];
        total: number;
        totalPages: number;
      }>(`/history/v2?${params.toString()}`);
      setRows(res.rows);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      addToast({
        title: 'Failed to load history',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [viewKey, page, pageSize, sortDir, fromDate, toDate, search, addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExport = async (format: 'csv' | 'xlsx') => {
    try {
      const params = new URLSearchParams({
        view: viewKey,
        page: String(page),
        pageSize: String(pageSize),
        sortDir,
        scope: exportScope,
        format,
      });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/history/v2/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `solvance-history-${viewKey}-${exportScope}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      addToast({ title: `Exported ${exportScope} (${format.toUpperCase()})`, variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const activeLabel = HISTORY_VIEWS.find((v) => v.key === viewKey)?.label || '01 Log History';
  const columns = rows.length > 0 ? Object.keys(rows[0]) : ['Timestamp', 'Employee', 'Account Ref', 'Portfolio', 'Event', 'Status', 'Details'];

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEmployee ? `My History — ${activeLabel}` : `History — ${activeLabel}`}
        breadcrumbs={['Operations', isEmployee ? 'My History' : 'History', activeLabel]}
        onRefresh={() => void load()}
        refreshing={loading}
      />

      {/* 17-View Selector */}
      <Card className="p-3">
        <div className="flex flex-wrap gap-1.5">
          {HISTORY_VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              onClick={() => {
                setPage(1);
                navigate(`/history/${v.key}`);
              }}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                viewKey === v.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-bg-surface text-text-secondary hover:bg-bg-muted'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            type="date"
            aria-label="From Date"
            value={fromDate}
            onChange={(e) => {
              setPage(1);
              setFromDate(e.target.value);
            }}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          />
          <input
            type="date"
            aria-label="To Date"
            value={toDate}
            onChange={(e) => {
              setPage(1);
              setToDate(e.target.value);
            }}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search account, employee, event..."
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-xs"
            />
          </div>
          <select
            value={sortDir}
            onChange={(e) => setSortDir(e.target.value as 'desc' | 'asc')}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>
      </Card>

      {/* Table + Pagination + Export right beside pagination */}
      <Card className="space-y-4 p-5">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={`No records in ${activeLabel}`}
            description="Matching immutable history entries will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  {columns.map((c) => (
                    <th key={c} className="py-2.5 pr-3 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, i) => (
                  <tr key={i} className="hover:bg-bg-muted/40">
                    {columns.map((c) => (
                      <td key={c} className="py-2.5 pr-3">
                        {String(r[c] ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination & Export side-by-side */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-text-muted">
              Total: <strong className="text-text">{total}</strong> records • Page {page} of {totalPages}
            </span>
            <select
              aria-label="Page size"
              value={pageSize}
              onChange={(e) => {
                setPage(1);
                setPageSize(Number(e.target.value) as 10 | 25 | 50 | 100);
              }}
              className="rounded border border-border bg-bg-surface px-2 py-1 text-xs"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
            </select>
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Export scope"
              value={exportScope}
              onChange={(e) => setExportScope(e.target.value as 'page' | 'all')}
              className="rounded border border-border bg-bg-surface px-2 py-1 text-xs"
            >
              <option value="page">Current Page</option>
              <option value="all">All Filtered Results</option>
            </select>
            <Button size="sm" variant="outline" onClick={() => void handleExport('csv')}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleExport('xlsx')}>
              <Download className="h-3.5 w-3.5" /> Export XLSX
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
