import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from '@tanstack/react-table';
import {
  Activity,
  BarChart2,
  Filter,
  LayoutGrid,
  PieChart as PieChartIcon,
  RotateCcw,
  Search,
  Trophy,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
} from '@/components/ui/Primitives';
import { MultiSelect } from '@/components/ui/MultiSelect';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { AgentDetailDrawer } from '@/components/drawers/AgentDetailDrawer';
import { ClickToCallButton } from '@/components/telephony/ClickToCallButton';
import { KpiCard } from './components/KpiCard';
import { DpSummaryCard } from './components/DpSummaryCard';
import { useDebounce } from '@/hooks/useDebounce';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { apiFetch } from '@/services/api';
import { getSocket } from '@/services/socket';
import { useRealtimeStore } from '@/store/useRealtimeStore';
import { Account, DashboardPayload } from '@/types';
import { cn, formatCompactCurrency, formatCurrency, formatTimeAgo } from '@/lib/utils';

const columnHelper = createColumnHelper<Account>();

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const [period, setPeriod] = useState<'today' | 'period'>(
    searchParams.get('period') === 'period' ? 'period' : 'today',
  );
  const [viewMode, setViewMode] = useState<'chart' | 'grid'>('chart');
  const [startDate, setStartDate] = useState(searchParams.get('startDate') || '');
  const [endDate, setEndDate] = useState(searchParams.get('endDate') || '');
  const [sources, setSources] = useState<string[]>(
    searchParams.get('source')?.split(',').filter(Boolean) || [],
  );
  const [campaigns, setCampaigns] = useState<string[]>(
    searchParams.get('campaign')?.split(',').filter(Boolean) || [],
  );
  const [groups, setGroups] = useState<string[]>(
    searchParams.get('group')?.split(',').filter(Boolean) || [],
  );
  const [buckets, setBuckets] = useState<string[]>(
    searchParams.get('bucket')?.split(',').filter(Boolean) || [],
  );
  const [tcls, setTcls] = useState<string[]>(
    searchParams.get('tcl')?.split(',').filter(Boolean) || [],
  );
  const [fosList, setFosList] = useState<string[]>(
    searchParams.get('fos')?.split(',').filter(Boolean) || [],
  );
  const [disposition, setDisposition] = useState(searchParams.get('disposition') || '');
  const [searchText, setSearchText] = useState(searchParams.get('search') || '');

  const debouncedSearch = useDebounce(searchText, 300);

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  const { connected, activityFeed, leaderboard, setActivityFeed, setLeaderboard } =
    useRealtimeStore();

  const buildQueryParams = useCallback(() => {
    const p = new URLSearchParams();
    p.set('period', period);
    if (startDate) p.set('startDate', startDate);
    if (endDate) p.set('endDate', endDate);
    if (sources.length) p.set('source', sources.join(','));
    if (campaigns.length) p.set('campaign', campaigns.join(','));
    if (groups.length) p.set('group', groups.join(','));
    if (buckets.length) p.set('bucket', buckets.join(','));
    if (tcls.length) p.set('tcl', tcls.join(','));
    if (fosList.length) p.set('fos', fosList.join(','));
    if (disposition) p.set('disposition', disposition);
    if (debouncedSearch) p.set('search', debouncedSearch);
    return p;
  }, [
    period,
    startDate,
    endDate,
    sources,
    campaigns,
    groups,
    buckets,
    tcls,
    fosList,
    disposition,
    debouncedSearch,
  ]);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const qp = buildQueryParams();
    setSearchParams(qp, { replace: true });
    try {
      const res = await apiFetch<DashboardPayload>(`/dashboard?${qp.toString()}`);
      setData(res);
      if (res.activityFeed.length) setActivityFeed(res.activityFeed);
      if (res.leaderboard.length) setLeaderboard(res.leaderboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams, setSearchParams, setActivityFeed, setLeaderboard]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    const socket = getSocket();
    const onSync = () => void fetchDashboard();
    socket.on('dashboard:sync', onSync);
    return () => {
      socket.off('dashboard:sync', onSync);
    };
  }, [fetchDashboard]);

  const drillToAccounts = (extra: Record<string, string>) => {
    const qp = buildQueryParams();
    if (startDate) qp.set('from', startDate);
    if (endDate) qp.set('to', endDate);
    Object.entries(extra).forEach(([k, v]) => qp.set(k, v));
    navigate(`/dashboard/accounts?${qp.toString()}`);
  };

  const handleReset = () => {
    setStartDate('');
    setEndDate('');
    setSources([]);
    setCampaigns([]);
    setGroups([]);
    setBuckets([]);
    setTcls([]);
    setFosList([]);
    setDisposition('');
    setSearchText('');
  };

  const activeChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (startDate) chips.push({ key: 'startDate', label: `From: ${startDate}`, onRemove: () => setStartDate('') });
    if (endDate) chips.push({ key: 'endDate', label: `To: ${endDate}`, onRemove: () => setEndDate('') });
    if (disposition) chips.push({ key: 'disp', label: `KPI: ${disposition}`, onRemove: () => setDisposition('') });
    if (debouncedSearch) chips.push({ key: 'search', label: `Search: ${debouncedSearch}`, onRemove: () => setSearchText('') });
    sources.forEach((v) =>
      chips.push({ key: `src-${v}`, label: `Source: ${v}`, onRemove: () => setSources((s) => s.filter((x) => x !== v)) }),
    );
    campaigns.forEach((v) =>
      chips.push({ key: `cmp-${v}`, label: `Campaign: ${v}`, onRemove: () => setCampaigns((s) => s.filter((x) => x !== v)) }),
    );
    groups.forEach((v) =>
      chips.push({ key: `grp-${v}`, label: `Group: ${v}`, onRemove: () => setGroups((s) => s.filter((x) => x !== v)) }),
    );
    buckets.forEach((v) =>
      chips.push({ key: `bkt-${v}`, label: `Bucket: ${v}`, onRemove: () => setBuckets((s) => s.filter((x) => x !== v)) }),
    );
    tcls.forEach((v) =>
      chips.push({ key: `tcl-${v}`, label: `TCL: ${v}`, onRemove: () => setTcls((s) => s.filter((x) => x !== v)) }),
    );
    fosList.forEach((v) =>
      chips.push({ key: `fos-${v}`, label: `FOS: ${v}`, onRemove: () => setFosList((s) => s.filter((x) => x !== v)) }),
    );
    return chips;
  }, [startDate, endDate, disposition, debouncedSearch, sources, campaigns, groups, buckets, tcls, fosList]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('accountNumber', {
        header: 'Account #',
        cell: (info) => <span className="font-semibold text-primary">{info.getValue()}</span>,
      }),
      columnHelper.accessor('customerName', {
        header: 'Customer',
        cell: (info) => (
          <div className="space-y-1">
            <p className="font-medium text-text">{info.getValue()}</p>
            <ClickToCallButton phone={info.row.original.phone} accountId={info.row.original.id} />
          </div>
        ),
      }),
      columnHelper.accessor('disposition', {
        header: 'DP Code',
        cell: (info) => {
          const val = info.getValue();
          const variant =
            val === 'PTP' || val === 'PAID'
              ? 'success'
              : val === 'BPTP' || val === 'DISP'
                ? 'danger'
                : val === 'LPTP'
                  ? 'warning'
                  : 'info';
          return <Badge variant={variant}>{val}</Badge>;
        },
      }),
      columnHelper.accessor('bucket', { header: 'Bucket' }),
      columnHelper.accessor('campaign', { header: 'Campaign' }),
      columnHelper.accessor('agentName', { header: 'Agent' }),
      columnHelper.accessor('overdueAmount', {
        header: 'Overdue',
        cell: (info) => <span className="font-semibold tabular-nums">{formatCurrency(info.getValue())}</span>,
      }),
    ],
    [],
  );

  const table = useReactTable({
    data: data?.accounts || [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 8 } },
  });

  const filterControls = (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
      <div>
        <label className="mb-1 block text-[11px] font-medium text-text-muted">Start Date</label>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text transition-colors duration-150 ease-in-out focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[rgba(13,148,136,0.18)]"
        />
      </div>
      <div>
        <label className="mb-1 block text-[11px] font-medium text-text-muted">End Date</label>
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text transition-colors duration-150 ease-in-out focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[rgba(13,148,136,0.18)]"
        />
      </div>
      <div className="sm:pt-5">
        <MultiSelect
          label="Source"
          options={data?.filterOptions.sources || []}
          selected={sources}
          onChange={setSources}
        />
      </div>
      <div className="sm:pt-5">
        <MultiSelect
          label="Campaign"
          options={data?.filterOptions.campaigns || []}
          selected={campaigns}
          onChange={setCampaigns}
        />
      </div>
      <div className="sm:pt-5">
        <MultiSelect
          label="Group"
          options={data?.filterOptions.groups || []}
          selected={groups}
          onChange={setGroups}
        />
      </div>
      <MultiSelect
        label="Bucket"
        options={data?.filterOptions.buckets || []}
        selected={buckets}
        onChange={setBuckets}
      />
      <MultiSelect
        label="TCL"
        options={data?.filterOptions.tcls || []}
        selected={tcls}
        onChange={setTcls}
      />
      <MultiSelect
        label="FOS"
        options={data?.filterOptions.fos || []}
        selected={fosList}
        onChange={setFosList}
      />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-muted" />
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Search AC, CR, customer..."
          aria-label="Search accounts"
          className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 ease-in-out focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[rgba(13,148,136,0.18)]"
        />
      </div>
      <div className="flex items-center gap-2">
        <Button onClick={() => void fetchDashboard()} className="flex-1">
          <Search className="h-4 w-4" />
          Search
        </Button>
        <Button variant="outline" onClick={handleReset} aria-label="Reset filters">
          <RotateCcw className="h-4 w-4" />
          Reset
        </Button>
      </div>
    </div>
  );

  const kpiList = data ? [data.kpis.ptp, data.kpis.cbk, data.kpis.bptp, data.kpis.lptp] : [];

  useEffect(() => {
    const onRefresh = () => void fetchDashboard();
    window.addEventListener('solvance:refresh', onRefresh);
    return () => window.removeEventListener('solvance:refresh', onRefresh);
  }, [fetchDashboard]);

  useEffect(() => {
    if (searchParams.get('openFilters') === '1') {
      setMobileFilterOpen(true);
    }
  }, [searchParams]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections Command Center"
        breadcrumbs={['Dashboard', 'Overview']}
        onRefresh={() => void fetchDashboard()}
        refreshing={loading}
        lastUpdated={data?.updatedAt}
      />

      {error && <ErrorState message={error} onRetry={() => void fetchDashboard()} />}

      {/* 4 KPI Cards — horizontal scroll-snap carousel on mobile, 4-col grid on desktop */}
      <section
        data-tour="dashboard-kpis"
        aria-label="Key Performance Indicators"
        className={
          isMobile
            ? 'flex snap-x snap-mandatory gap-3 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4'
            : 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'
        }
      >
        {loading && !data
          ? Array.from({ length: 4 }).map((_, i) => (
              <Skeleton
                key={i}
                className={
                  isMobile
                    ? 'h-36 w-[78%] shrink-0 snap-start rounded-[20px]'
                    : 'h-36 w-full rounded-card'
                }
              />
            ))
          : kpiList.map((kpi) => (
              <div key={kpi.key} className={isMobile ? 'w-[78%] shrink-0 snap-start' : undefined}>
                <KpiCard
                  data={kpi}
                  active={disposition === kpi.key}
                  onClick={() => drillToAccounts({ type: kpi.key })}
                />
              </div>
            ))}
      </section>

      {/* Filter Bar (Desktop) / Compact Chip Bar (Mobile) */}
      {isMobile ? (
        <div
          data-tour="dashboard-filters"
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-full border border-border bg-bg-surface px-4 text-xs font-semibold text-text shadow-soft active:scale-[0.98]"
          >
            <Filter className="h-3.5 w-3.5 text-primary" />
            <span>Filters {activeChips.length > 0 ? `(${activeChips.length})` : ''}</span>
          </button>
          {activeChips.length > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="flex min-h-[42px] items-center gap-1 rounded-full border border-border bg-bg-surface px-3.5 text-xs font-medium text-text-secondary active:scale-[0.98]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      ) : (
        <Card data-tour="dashboard-filters" className="p-4">
          {filterControls}

          {activeChips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <span className="text-xs font-medium text-text-muted">Active filters:</span>
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                >
                  {chip.label}
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      <BottomSheet open={mobileFilterOpen} onClose={() => setMobileFilterOpen(false)} title="Filter Accounts">
        {filterControls}
      </BottomSheet>

      {/* Period Tabs & View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative inline-flex rounded-xl border border-border bg-bg-surface p-1">
          {(
            [
              { id: 'today', label: 'Today' },
              {
                id: 'period',
                label: startDate && endDate ? `This Period (${startDate} – ${endDate})` : 'This Period (30d)',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id)}
              className={cn(
                'relative z-10 min-h-[38px] rounded-lg px-4 text-xs font-semibold transition-colors',
                period === tab.id ? 'text-primary-foreground' : 'text-text-secondary hover:text-text',
              )}
            >
              {period === tab.id && (
                <motion.span
                  layoutId="periodTab"
                  transition={{ duration: 0.18 }}
                  className="absolute inset-0 -z-10 rounded-lg bg-primary shadow-sm"
                />
              )}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium',
              connected
                ? 'border-primary/20 bg-primary-soft text-primary-hover'
                : 'border-border bg-bg-surface text-warning-fg',
            )}
          >
            {connected ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-[var(--ptp)]" />
                <span>Live Socket</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-warning-fg" />
                <span>Connecting...</span>
              </>
            )}
          </span>

          <div className="inline-flex rounded-xl border border-border bg-bg-surface p-1">
            <button
              type="button"
              onClick={() => setViewMode('chart')}
              aria-label="Chart view"
              className={cn(
                'flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium',
                viewMode === 'chart' ? 'bg-primary text-primary-foreground' : 'text-text-secondary',
              )}
            >
              <PieChartIcon className="h-3.5 w-3.5" />
              Chart
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={cn(
                'flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium',
                viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-text-secondary',
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grid
            </button>
          </div>
        </div>
      </div>

      {/* DP Code Summary Cards */}
      <div data-tour="dashboard-chart" className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {loading && !data ? (
          <>
            <Skeleton className="h-72 w-full rounded-card" />
            <Skeleton className="h-72 w-full rounded-card" />
          </>
        ) : data ? (
          <>
            <DpSummaryCard
              title="DP Code Summary – Flows"
              subtitle="Distribution across disposition codes"
              data={data.dpFlows}
              viewMode={viewMode}
              exportPrefix="dp-code-flows"
              filteredAccounts={data.accounts}
              onDrillDown={(code) => drillToAccounts({ type: code })}
            />
            <DpSummaryCard
              title="DP Code Summary – Vintage"
              subtitle="Account aging across loan vintage"
              data={data.dpVintage}
              viewMode={viewMode}
              exportPrefix="dp-code-vintage"
              filteredAccounts={data.accounts}
              onDrillDown={(vintage) => drillToAccounts({ vintage })}
            />
          </>
        ) : null}
      </div>

      {/* Accounts Table + Realtime Feed & Leaderboard */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-text">
                Filtered Accounts ({data?.totalMatched ?? 0})
              </h2>
              <p className="text-xs text-text-muted">Click any row to inspect &amp; take action</p>
            </div>
            <BarChart2 className="h-5 w-5 text-text-muted" />
          </div>

          {loading && !data ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : !data?.accounts.length ? (
            <EmptyState
              title="No accounts yet"
              description="Import your borrower portfolio via CSV/Excel or adjust your filters to get started."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" onClick={() => navigate('/portfolio-settings')}>
                    + Import Accounts (CSV/Excel)
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleReset}>
                    Reset filters
                  </Button>
                </div>
              }
            />
          ) : isMobile ? (
            <div className="space-y-3">
              {table.getRowModel().rows.map((row) => {
                const acc = row.original;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setSelectedAccountId(acc.id)}
                    className="w-full rounded-xl border border-border bg-bg p-3.5 text-left transition-colors hover:border-primary"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-primary">{acc.accountNumber}</span>
                      <Badge variant="info">{acc.disposition}</Badge>
                    </div>
                    <p className="mt-1 text-sm font-medium text-text">{acc.customerName}</p>
                    <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                      <span>{acc.bucket}</span>
                      <span className="font-semibold text-text">{formatCurrency(acc.overdueAmount)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id} className="border-b border-border text-text-muted">
                      {hg.headers.map((header) => (
                        <th key={header.id} className="py-2.5 pr-3 font-medium">
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody className="divide-y divide-border">
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => setSelectedAccountId(row.original.id)}
                      className="cursor-pointer transition-colors hover:bg-bg-muted/60"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="py-3 pr-3">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-text-muted">
                <span>
                  Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => table.previousPage()}
                    disabled={!table.getCanPreviousPage()}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => table.nextPage()}
                    disabled={!table.getCanNextPage()}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          )}
        </Card>

        {/* Realtime Feed + Leaderboard */}
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-text">
                <Activity className="h-4 w-4 text-primary" />
                Live Activity Feed
              </h2>
              <Badge variant={connected ? 'success' : 'warning'}>{connected ? 'Live' : 'Syncing'}</Badge>
            </div>
            <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
              {activityFeed.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-muted">No recent activity yet</p>
              ) : (
                activityFeed.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedAccountId(item.accountNumber)}
                    className="w-full rounded-xl border border-border bg-bg/60 p-2.5 text-left text-xs transition-colors hover:border-primary"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={item.type === 'BPTP' ? 'danger' : item.type === 'PTP' || item.type === 'PAYMENT' ? 'success' : 'info'}>
                        {item.type}
                      </Badge>
                      <span className="text-[11px] text-text-muted">{formatTimeAgo(item.timestamp)}</span>
                    </div>
                    <p className="mt-1.5 text-text-secondary">{item.message}</p>
                  </button>
                ))
              )}
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold text-text">
                <Trophy className="h-4 w-4 text-warning-fg" />
                Live Agent Leaderboard
              </h2>
            </div>
            <div className="space-y-2">
              {leaderboard.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-muted">No agent activity yet</p>
              ) : (
                leaderboard.slice(0, 6).map((agent, idx) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setSelectedAgentId(agent.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-border bg-bg/60 px-3 py-2 text-left text-xs transition-colors hover:border-primary"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">
                      {idx + 1}
                    </span>
                    <div>
                      <p className="font-semibold text-text">{agent.name}</p>
                      <p className="text-[11px] text-text-muted">
                        {agent.ptpCount} PTPs • {agent.conversionRate}% conv
                      </p>
                    </div>
                  </div>
                  <span className="font-bold tabular-nums text-success-fg">
                    {formatCompactCurrency(agent.collectedAmount)}
                  </span>
                </button>
              ))
              )}
            </div>
          </Card>
        </div>
      </div>

      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void fetchDashboard()}
      />

      <AgentDetailDrawer
        agentIdOrName={selectedAgentId}
        onClose={() => setSelectedAgentId(null)}
        onSelectAccount={(accNum) => {
          setSelectedAgentId(null);
          setSelectedAccountId(accNum);
        }}
      />
    </div>
  );
}
