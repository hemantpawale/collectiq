import { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, FolderDown, MapPin, RefreshCw, Search, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { CustomerFieldStatus, FieldVisitListItem, FieldWorkSummary } from '@/types';
import { ExportButton, ExportsPanel } from './ExportButton';
import { FeedbackDetailDrawer } from './FeedbackDetailDrawer';
import { FIELD_STATUS_META, FIELD_STATUS_OPTIONS } from './fieldStatusMeta';

function getTodayIst(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

interface VisitsResponse {
  items: FieldVisitListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  employees: { id: string; name: string; role: string }[];
  campaigns: { id: string; name: string }[];
}

export function FeedbackTab({
  onOpenCustomerTimeline,
}: {
  onOpenCustomerTimeline: (customerId: string) => void;
}) {
  const today = useMemo(() => getTodayIst(), []);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [selectedEmployees, setSelectedEmployees] = useState<string[]>([]);
  const [campaignId, setCampaignId] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<CustomerFieldStatus[]>([]);
  const [hasPhoto, setHasPhoto] = useState<'' | 'true' | 'false'>('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [data, setData] = useState<VisitsResponse | null>(null);
  const [summary, setSummary] = useState<FieldWorkSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [showExportsPanel, setShowExportsPanel] = useState(false);
  const [exportsRefreshTick, setExportsRefreshTick] = useState(0);
  const [focusedRowIdx, setFocusedRowIdx] = useState<number>(-1);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(searchInput);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const queryString = useMemo(() => {
    const p = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (selectedEmployees.length) p.set('employee_id', selectedEmployees.join(','));
    if (campaignId) p.set('campaign_id', campaignId);
    if (selectedStatuses.length) p.set('customer_status', selectedStatuses.join(','));
    if (hasPhoto) p.set('has_photo', hasPhoto);
    if (debouncedSearch.trim()) p.set('search', debouncedSearch.trim());
    return p.toString();
  }, [page, pageSize, fromDate, toDate, selectedEmployees, campaignId, selectedStatuses, hasPhoto, debouncedSearch]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [visitsRes, sumRes] = await Promise.all([
        apiFetch<VisitsResponse>(`/agency/field-visits?${queryString}`),
        apiFetch<{ summary: FieldWorkSummary }>('/agency/field-work/summary'),
      ]);
      setData(visitsRes);
      setSummary(sumRes.summary);
      setFocusedRowIdx(-1);
    } catch {
      setError('Unable to load field feedback right now. Your data is safe — please retry.');
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    void load();
  }, [load]);

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
    setSelectedEmployees([]);
    setCampaignId('');
    setSelectedStatuses([]);
    setHasPhoto('');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const activeChips: { key: string; label: string; onClear: () => void }[] = [];
  if (fromDate || toDate) {
    activeChips.push({
      key: 'dates',
      label: `Dates: ${fromDate || '...'} → ${toDate || '...'}`,
      onClear: () => { setFromDate(''); setToDate(''); setPage(1); },
    });
  }
  if (selectedEmployees.length) {
    activeChips.push({
      key: 'emp',
      label: `${selectedEmployees.length} Employee(s)`,
      onClear: () => { setSelectedEmployees([]); setPage(1); },
    });
  }
  if (campaignId) {
    activeChips.push({
      key: 'camp',
      label: `Campaign: ${data?.campaigns.find((c) => c.id === campaignId)?.name || campaignId}`,
      onClear: () => { setCampaignId(''); setPage(1); },
    });
  }
  if (selectedStatuses.length) {
    activeChips.push({
      key: 'status',
      label: `Status: ${selectedStatuses.map((s) => FIELD_STATUS_META[s]?.label || s).join(', ')}`,
      onClear: () => { setSelectedStatuses([]); setPage(1); },
    });
  }
  if (hasPhoto) {
    activeChips.push({
      key: 'photo',
      label: hasPhoto === 'true' ? 'With Photo' : 'No Photo',
      onClear: () => { setHasPhoto(''); setPage(1); },
    });
  }
  if (debouncedSearch.trim()) {
    activeChips.push({
      key: 'search',
      label: `Search: "${debouncedSearch.trim()}"`,
      onClear: () => { setSearchInput(''); setDebouncedSearch(''); setPage(1); },
    });
  }

  const items = data?.items || [];

  const handleTableKeyDown = (e: React.KeyboardEvent) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setFocusedRowIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusedRowIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && focusedRowIdx >= 0 && items[focusedRowIdx]) {
      e.preventDefault();
      setSelectedVisitId(items[focusedRowIdx].id);
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Total Visits</p>
          <p className="mt-1 text-xl font-bold text-text">{summary?.totalVisits ?? 0}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Promise to Pay</p>
          <p className="mt-1 text-xl font-bold text-primary">{summary?.countsByStatus?.PROMISE_TO_PAY ?? 0}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Paid (Full + Partial)</p>
          <p className="mt-1 text-xl font-bold text-success-fg">
            {(summary?.countsByStatus?.PAID_IN_FULL ?? 0) + (summary?.countsByStatus?.PARTIAL_PAYMENT_MADE ?? 0)}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Refused</p>
          <p className="mt-1 text-xl font-bold text-danger-fg">{summary?.countsByStatus?.REFUSED ?? 0}</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Photos Uploaded</p>
          <p className="mt-1 text-xl font-bold text-text">{summary?.photoCoveragePct ?? 0}%</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] text-text-muted">Visits Today</p>
          <p className="mt-1 text-xl font-bold text-text">{summary?.visitsToday ?? 0}</p>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card className="space-y-3 p-4 text-xs">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-from">From Date</label>
            <input
              id="fw-from"
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-to">To Date</label>
            <input
              id="fw-to"
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1); }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-emp">Employee</label>
            <select
              id="fw-emp"
              value={selectedEmployees[0] || ''}
              onChange={(e) => { setSelectedEmployees(e.target.value ? [e.target.value] : []); setPage(1); }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            >
              <option value="">All Employees</option>
              {(data?.employees || []).map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-camp">Campaign</label>
            <select
              id="fw-camp"
              value={campaignId}
              onChange={(e) => { setCampaignId(e.target.value); setPage(1); }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            >
              <option value="">All Campaigns</option>
              {(data?.campaigns || []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-status">Customer Status</label>
            <select
              id="fw-status"
              value={selectedStatuses[0] || ''}
              onChange={(e) => {
                setSelectedStatuses(e.target.value ? [e.target.value as CustomerFieldStatus] : []);
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            >
              <option value="">All Statuses</option>
              {FIELD_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-text-muted" htmlFor="fw-photo">Has Photo</label>
            <select
              id="fw-photo"
              value={hasPhoto}
              onChange={(e) => { setHasPhoto(e.target.value as '' | 'true' | 'false'); setPage(1); }}
              className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2.5"
            >
              <option value="">All Visits</option>
              <option value="true">With Photo Only</option>
              <option value="false">Without Photo</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-text-muted" />
            <input
              type="search"
              aria-label="Search customer name, account no, or phone"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search customer name, account no, phone..."
              className="h-9 w-full rounded-lg border border-border bg-bg-surface pl-8 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowExportsPanel((v) => !v)}>
              <FolderDown className="h-3.5 w-3.5" /> Exports
            </Button>
            <ExportButton
              totalRows={data?.total ?? 0}
              queryString={queryString}
              onJobCreated={() => setExportsRefreshTick((t) => t + 1)}
            />
          </div>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2.5">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onClear}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-bg-muted px-2.5 py-0.5 text-[11px] text-text hover:bg-bg-app"
              >
                <span>{chip.label}</span>
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              onClick={clearFilters}
              className="ml-1 text-[11px] font-medium text-primary underline"
            >
              Clear all
            </button>
          </div>
        )}
      </Card>

      {showExportsPanel && <ExportsPanel refreshTick={exportsRefreshTick} />}

      {error && (
        <Card className="flex items-center justify-between border-danger/30 bg-danger-soft p-3 text-xs text-danger-fg">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-3 w-3" /> Retry
          </Button>
        </Card>
      )}

      {/* Table / Mobile Cards */}
      <Card className="p-4">
        {loading ? (
          <div className="space-y-2 py-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No field feedback submitted for the selected filters."
            description="Try clearing the date or status filters to view all submitted field visits."
            action={<Button size="sm" variant="outline" onClick={clearFilters}>Clear filters</Button>}
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-2.5 md:hidden">
              {items.map((v) => (
                <div
                  key={v.id}
                  onClick={() => setSelectedVisitId(v.id)}
                  className="cursor-pointer space-y-2 rounded-xl border border-border bg-bg-muted/20 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-text">{v.customerName}</p>
                      <p className="font-mono text-[11px] text-text-muted">{v.accountNumber}</p>
                    </div>
                    <Badge variant={FIELD_STATUS_META[v.customerStatus]?.variant || 'neutral'}>
                      {FIELD_STATUS_META[v.customerStatus]?.label || v.customerStatus}
                    </Badge>
                  </div>
                  <p className="text-text-secondary">{v.feedbackPreview}</p>
                  <div className="flex items-center justify-between text-[11px] text-text-muted">
                    <span>{v.employeeName}</span>
                    <span>{new Date(v.visitedAt).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div
              tabIndex={0}
              onKeyDown={handleTableKeyDown}
              aria-label="Field visits feedback table"
              className="hidden overflow-x-auto rounded-xl border border-border focus:outline-none md:block"
            >
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead className="bg-bg-muted text-[11px] uppercase tracking-wider text-text-muted">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2.5 font-semibold">Visited At</th>
                    <th className="px-3 py-2.5 font-semibold">Employee</th>
                    <th className="px-3 py-2.5 font-semibold">Customer Name</th>
                    <th className="px-3 py-2.5 font-semibold">Account No.</th>
                    <th className="px-3 py-2.5 font-semibold">Campaign</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Feedback Preview</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Photo</th>
                    <th className="px-3 py-2.5 text-center font-semibold">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-bg-surface">
                  {items.map((v, idx) => (
                    <tr
                      key={v.id}
                      onClick={() => setSelectedVisitId(v.id)}
                      className={`cursor-pointer transition hover:bg-bg-muted/40 ${
                        focusedRowIdx === idx ? 'bg-primary-soft/40' : ''
                      }`}
                    >
                      <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                        {v.visitedAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-text">{v.employeeName}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-text">{v.customerName}</p>
                        <p className="font-mono text-[10px] text-text-muted">{v.customerPhoneMasked}</p>
                      </td>
                      <td className="px-3 py-2.5 font-mono">{v.accountNumber}</td>
                      <td className="px-3 py-2.5 text-text-secondary">{v.campaignName || '—'}</td>
                      <td className="px-3 py-2.5">
                        <Badge variant={FIELD_STATUS_META[v.customerStatus]?.variant || 'neutral'}>
                          {FIELD_STATUS_META[v.customerStatus]?.label || v.customerStatus}
                        </Badge>
                      </td>
                      <td className="max-w-xs truncate px-3 py-2.5 text-text-secondary" title={v.feedbackPreview}>
                        {v.feedbackPreview}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {v.hasPhoto ? (
                          <span className="inline-flex items-center justify-center rounded bg-emerald-100 p-1 text-emerald-700" title="Photo attached">
                            <Camera className="h-3.5 w-3.5" aria-label="Has photo" />
                          </span>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {typeof v.latitude === 'number' && typeof v.longitude === 'number' ? (
                          <button
                            type="button"
                            aria-label="View location in drawer"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedVisitId(v.id);
                            }}
                            className="inline-flex items-center justify-center rounded p-1 text-primary hover:bg-primary-soft"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {data && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                <span>
                  Page {data.page} of {data.totalPages} ({data.total.toLocaleString()} visits)
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                    className="h-8 rounded-lg border border-border bg-bg-surface px-2"
                  >
                    <option value={20}>20 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                  <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <Button size="sm" variant="outline" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <FeedbackDetailDrawer
        visitId={selectedVisitId}
        onClose={() => setSelectedVisitId(null)}
        onOpenCustomerTimeline={onOpenCustomerTimeline}
      />
    </div>
  );
}
