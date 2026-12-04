import { useCallback, useEffect, useState } from 'react';
import { Columns3, Search, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { Account } from '@/types';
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
  const addToast = useUIStore((s) => s.addToast);
  const [data, setData] = useState<AllocationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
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
    overdue: true,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AllocationsResponse>(
        `/accounts?page=${page}&pageSize=15&search=${encodeURIComponent(search)}`,
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void load();
  }, [load]);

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
    try {
      const res = await apiFetch<{ message: string }>('/accounts/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({
          accountIds: selectedIds,
          agentId: assignAgentId || undefined,
          fosId: assignFosId || undefined,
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
        onRefresh={() => void load()}
        refreshing={loading}
      />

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
                      {col}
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
                  {visibleCols.campaign && <th className="py-2.5 pr-3 font-medium">Campaign</th>}
                  {visibleCols.agent && <th className="py-2.5 pr-3 font-medium">Agent</th>}
                  {visibleCols.fos && <th className="py-2.5 pr-3 font-medium">FOS</th>}
                  {visibleCols.overdue && <th className="py-2.5 text-right font-medium">Overdue</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data?.items.map((acc) => (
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
                    {visibleCols.overdue && (
                      <td className="py-3 text-right font-semibold tabular-nums">
                        {formatCurrency(acc.overdueAmount)}
                      </td>
                    )}
                  </tr>
                ))}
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

      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void load()}
      />
    </div>
  );
}
