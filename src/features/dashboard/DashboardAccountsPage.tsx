import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileSpreadsheet } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { Account } from '@/types';
import { exportToExcel, formatCurrency } from '@/lib/utils';

export function DashboardAccountsPage() {
  const [searchParams] = useSearchParams();
  const addToast = useUIStore((s) => s.addToast);
  const [items, setItems] = useState<Account[]>([]);
  const [allFiltered, setAllFiltered] = useState<Account[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const type = searchParams.get('type') || searchParams.get('disposition') || '';
  const vintage = searchParams.get('vintage') || '';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qp = new URLSearchParams(searchParams);
      qp.set('page', String(page));
      qp.set('pageSize', '25');
      const res = await apiFetch<{
        items: Account[];
        allFiltered: Account[];
        total: number;
        totalPages: number;
      }>(`/accounts?${qp.toString()}`);
      setItems(res.items);
      setAllFiltered(res.allFiltered);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } finally {
      setLoading(false);
    }
  }, [searchParams, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExport = () => {
    exportToExcel(
      allFiltered.map((a) => ({
        AccountNumber: a.accountNumber,
        Customer: a.customerName,
        CRNumber: a.crNumber,
        Disposition: a.disposition,
        Vintage: a.vintage,
        Bucket: a.bucket,
        Campaign: a.campaign,
        Agent: a.agentName,
        FOS: a.fosName,
        OverdueAmount: a.overdueAmount,
        Status: a.status,
      })),
      `solvance-accounts-${type || vintage || 'filtered'}-${new Date().toISOString().slice(0, 10)}`,
      'Filtered Accounts',
    );
    addToast({
      title: 'Excel exported',
      description: `Exported ${allFiltered.length} matching account(s).`,
      variant: 'success',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1.5 text-xs text-text-muted">
            <Link to="/" className="font-medium text-primary hover:underline">
              Dashboard
            </Link>
            <span>/</span>
            <span className="font-medium text-text-secondary">
              {type ? `${type} Accounts` : vintage ? `Vintage ${vintage}` : 'Filtered Accounts'}
            </span>
          </nav>
          <h1 className="text-2xl font-bold tracking-tight text-text">
            {type ? `${type} Accounts (${total})` : vintage ? `Vintage ${vintage} (${total})` : `Filtered Accounts (${total})`}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Link to="/">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Button>
          </Link>
          <Button size="sm" onClick={handleExport} disabled={allFiltered.length === 0}>
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel ({allFiltered.length})
          </Button>
        </div>
      </div>

      <Card className="p-5">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No borrower accounts yet"
            description="Import your borrower portfolio via CSV/Excel or adjust your filters to get started."
            action={
              <Link to="/portfolio-settings">
                <Button size="sm">+ Import Borrower CSV</Button>
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Account #</th>
                  <th className="py-2.5 pr-3 font-medium">Customer</th>
                  <th className="py-2.5 pr-3 font-medium">DP Code</th>
                  <th className="py-2.5 pr-3 font-medium">Vintage</th>
                  <th className="py-2.5 pr-3 font-medium">Bucket</th>
                  <th className="py-2.5 pr-3 font-medium">Agent</th>
                  <th className="py-2.5 pr-3 font-medium">FOS</th>
                  <th className="py-2.5 text-right font-medium">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((acc) => (
                  <tr
                    key={acc.id}
                    onClick={() => setSelectedAccountId(acc.id)}
                    className="cursor-pointer transition-colors hover:bg-bg-muted/60"
                  >
                    <td className="py-3 pr-3 font-semibold text-primary">{acc.accountNumber}</td>
                    <td className="py-3 pr-3 font-medium text-text">{acc.customerName}</td>
                    <td className="py-3 pr-3">
                      <Badge variant="info">{acc.disposition}</Badge>
                    </td>
                    <td className="py-3 pr-3">{acc.vintage}</td>
                    <td className="py-3 pr-3">{acc.bucket}</td>
                    <td className="py-3 pr-3">{acc.agentName}</td>
                    <td className="py-3 pr-3">{acc.fosName}</td>
                    <td className="py-3 text-right font-semibold tabular-nums">
                      {formatCurrency(acc.overdueAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-text-muted">
              <span>
                Page {page} of {totalPages} • Total {total} accounts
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
                  disabled={page >= totalPages}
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
