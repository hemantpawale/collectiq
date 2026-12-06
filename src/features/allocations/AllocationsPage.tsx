import { useCallback, useEffect, useState } from 'react';
import { Calendar, Columns3, Lock, Search, Unlock, UserPlus } from 'lucide-react';
import { useAppMode } from '@/hooks/useAppMode';
import { ResponsiveCardList } from '@/components/mobile/ResponsiveCardList';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { Account, PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';

interface AllocationsResponse {
  items: Account[];
  total: number;
  page: number;
  totalPages: number;
  agents: { id: string; name: string; team: string }[];
  fos: { id: string; name: string; zone: string }[];
}

export function AllocationsPage() {
  const { isMobileApp } = useAppMode();
  const addToast = useUIStore((s) => s.addToast);
  const today = new Date().toISOString().slice(0, 10);
  const defaultTo = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const [queueOpened, setQueueOpened] = useState(false);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [allocationFrom, setAllocationFrom] = useState(today);
  const [allocationTo, setAllocationTo] = useState(defaultTo);

  const [data, setData] = useState<AllocationsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assignAgentId, setAssignAgentId] = useState('');
  const [assignFosId, setAssignFosId] = useState('');
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [visibleCols, setVisibleCols] = useState({
    customer: true,
    bucket: true,
    campaign: true,
    agent: true,
    fos: true,
    dateLimit: true,
    overdue: true,
  });

  useEffect(() => {
    void apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolios')
      .then((res) => setPortfolios(res.portfolios))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    if (!queueOpened) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        period: 'all',
        page: String(page),
        pageSize: '15',
        search,
      });
      if (selectedCampaign) params.set('campaign', selectedCampaign);
      const res = await apiFetch<AllocationsResponse>(`/accounts?${params.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [queueOpened, page, search, selectedCampaign]);

  useEffect(() => {
    if (queueOpened) {
      void load();
    }
  }, [queueOpened, load]);

  const handleOpenQueue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocationFrom || !allocationTo) {
      addToast({ title: 'Allocation Date Limit is required', variant: 'warning' });
      return;
    }
    if (allocationTo < allocationFrom) {
      addToast({ title: 'To Date must be on or after From Date', variant: 'error' });
      return;
    }
    setPage(1);
    setQueueOpened(true);
  };

  const toggleAll = () => {
    if (!data) return;
    if (selectedIds.length === data.items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(data.items.map((i) => i.id));
    }
  };

  const handleBulkAssign = async () => {
    if (!selectedIds.length || (!assignAgentId && !assignFosId)) {
      addToast({ title: 'Select accounts and an Agent or FOS first', variant: 'warning' });
      return;
    }
    if (!allocationFrom || !allocationTo || allocationTo < allocationFrom) {
      addToast({ title: 'Valid Allocation Date Limit (From / To) is required', variant: 'warning' });
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/accounts/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({
          accountIds: selectedIds,
          agentId: assignAgentId || undefined,
          fosId: assignFosId || undefined,
          allocationFrom,
          allocationTo,
        }),
      });
      addToast({ title: 'Bulk assignment complete', description: res.message, variant: 'success' });
      setSelectedIds([]);
      void load();
    } catch (err) {
      addToast({
        title: 'Assignment failed',
        description: err instanceof Error ? err.message : 'Insufficient permissions',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Allocations"
        breadcrumbs={['Overview', 'Allocations']}
        onRefresh={queueOpened ? () => void load() : undefined}
        refreshing={loading}
      />

      {/* Allocation Filter & Date Limit Gate (prevents opening all accounts directly) */}
      <Card data-tour="allocations-filters" className="p-5">
        <form onSubmit={handleOpenQueue} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Portfolio / Campaign</label>
            <select
              aria-label="Filter by portfolio"
              value={selectedCampaign}
              onChange={(e) => {
                setSelectedCampaign(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
            >
              <option value="">All Portfolios</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-text-muted">
              <Calendar className="h-3.5 w-3.5" /> Date Limit From
            </label>
            <input
              type="date"
              required
              aria-label="Allocation Date From"
              value={allocationFrom}
              onChange={(e) => setAllocationFrom(e.target.value)}
              className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-text-muted">
              <Calendar className="h-3.5 w-3.5" /> Date Limit To
            </label>
            <input
              type="date"
              required
              aria-label="Allocation Date To"
              value={allocationTo}
              onChange={(e) => setAllocationTo(e.target.value)}
              className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
            />
          </div>

          <div className="flex items-end gap-2">
            <Button type="submit" className="w-full">
              {queueOpened ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              {queueOpened ? 'Apply Filter & Reload' : 'Open Allocation Queue'}
            </Button>
          </div>
        </form>
      </Card>

      {!queueOpened ? (
        <Card className="flex flex-col items-center justify-center p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
            <Calendar className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-text">Select Portfolio &amp; Date Limit to Open Allocations</h2>
          <p className="mt-1 max-w-md text-xs text-text-muted">
            To prevent accidental bulk edits, choose a Portfolio/Campaign and set the Allocation Date Limit (From / To) above, then click <strong>Open Allocation Queue</strong>.
          </p>
        </Card>
      ) : (
        <>
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-muted" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter accounts..."
                  className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-sm text-text"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Assign to Agent"
                  value={assignAgentId}
                  onChange={(e) => setAssignAgentId(e.target.value)}
                  className="min-h-[44px] rounded-control border border-border bg-bg-surface px-3 text-xs text-text"
                >
                  <option value="">Select Agent...</option>
                  {data?.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.team})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Assign to FOS"
                  value={assignFosId}
                  onChange={(e) => setAssignFosId(e.target.value)}
                  className="min-h-[44px] rounded-control border border-border bg-bg-surface px-3 text-xs text-text"
                >
                  <option value="">Select FOS...</option>
                  {data?.fos.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.zone})
                    </option>
                  ))}
                </select>

                <Button onClick={handleBulkAssign} disabled={selectedIds.length === 0}>
                  <UserPlus className="h-4 w-4" />
                  Bulk Assign ({selectedIds.length})
                </Button>

                <div className="relative">
                  <Button variant="outline" onClick={() => setShowColumnsMenu((v) => !v)}>
                    <Columns3 className="h-4 w-4" />
                    Columns
                  </Button>
                  {showColumnsMenu && (
                    <div className="absolute right-0 top-full z-30 mt-1.5 w-44 rounded-card border border-border bg-bg-surface p-2 shadow-elevated">
                      {(Object.keys(visibleCols) as Array<keyof typeof visibleCols>).map((col) => (
                        <label
                          key={col}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs capitalize hover:bg-bg-muted"
                        >
                          <input
                            type="checkbox"
                            checked={visibleCols[col]}
                            onChange={(e) =>
                              setVisibleCols((prev) => ({ ...prev, [col]: e.target.checked }))
                            }
                          />
                          {col === 'dateLimit' ? 'Date Limit' : col}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            {loading && !data ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : isMobileApp ? (
              <ResponsiveCardList
                emptyText="No accounts in this allocation filter"
                items={(data?.items || []).map((acc) => {
                  const expired = acc.allocationTo ? acc.allocationTo < today : false;
                  return {
                    id: acc.id,
                    primary: `${acc.accountNumber} • ${acc.customerName}`,
                    secondary: `${acc.campaign} • ${acc.bucket} • Agent: ${acc.agentName}`,
                    meta: `Overdue ${formatCurrency(acc.overdueAmount)}`,
                    status:
                      acc.allocationFrom && acc.allocationTo
                        ? `${acc.allocationFrom} → ${acc.allocationTo}`
                        : 'Not set',
                    statusVariant: expired ? 'danger' : 'info',
                    onClick: () => setSelectedAccountId(acc.id),
                  };
                })}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-text-muted">
                      <th className="py-2.5 pr-3">
                        <input
                          type="checkbox"
                          aria-label="Select all rows"
                          checked={Boolean(data?.items.length && selectedIds.length === data.items.length)}
                          onChange={toggleAll}
                        />
                      </th>
                      <th className="py-2.5 pr-3 font-medium">Account #</th>
                      {visibleCols.customer && <th className="py-2.5 pr-3 font-medium">Customer</th>}
                      {visibleCols.bucket && <th className="py-2.5 pr-3 font-medium">Bucket</th>}
                      {visibleCols.campaign && <th className="py-2.5 pr-3 font-medium">Portfolio</th>}
                      {visibleCols.agent && <th className="py-2.5 pr-3 font-medium">Agent</th>}
                      {visibleCols.fos && <th className="py-2.5 pr-3 font-medium">FOS</th>}
                      {visibleCols.dateLimit && <th className="py-2.5 pr-3 font-medium">Date Limit</th>}
                      {visibleCols.overdue && <th className="py-2.5 text-right font-medium">Overdue</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data?.items.map((acc) => {
                      const expired = acc.allocationTo ? acc.allocationTo < today : false;
                      return (
                        <tr key={acc.id} className="hover:bg-bg-muted/50">
                          <td className="py-3 pr-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${acc.accountNumber}`}
                              checked={selectedIds.includes(acc.id)}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked ? [...prev, acc.id] : prev.filter((id) => id !== acc.id),
                                )
                              }
                            />
                          </td>
                          <td className="py-3 pr-3">
                            <button
                              type="button"
                              onClick={() => setSelectedAccountId(acc.id)}
                              className="font-semibold text-primary hover:underline"
                            >
                              {acc.accountNumber}
                            </button>
                          </td>
                          {visibleCols.customer && <td className="py-3 pr-3 font-medium">{acc.customerName}</td>}
                          {visibleCols.bucket && (
                            <td className="py-3 pr-3">
                              <Badge variant="neutral">{acc.bucket}</Badge>
                            </td>
                          )}
                          {visibleCols.campaign && <td className="py-3 pr-3">{acc.campaign}</td>}
                          {visibleCols.agent && <td className="py-3 pr-3">{acc.agentName}</td>}
                          {visibleCols.fos && <td className="py-3 pr-3">{acc.fosName}</td>}
                          {visibleCols.dateLimit && (
                            <td className="py-3 pr-3">
                              {acc.allocationFrom && acc.allocationTo ? (
                                <Badge variant={expired ? 'danger' : 'info'}>
                                  {acc.allocationFrom} → {acc.allocationTo}
                                </Badge>
                              ) : (
                                <span className="text-text-muted">Not set</span>
                              )}
                            </td>
                          )}
                          {visibleCols.overdue && (
                            <td className="py-3 text-right font-semibold tabular-nums">
                              {formatCurrency(acc.overdueAmount)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-text-muted">
                  <span>
                    Page {data?.page} of {data?.totalPages} ({data?.total} accounts)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!data || page >= data.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void load()}
      />
    </div>
  );
}
