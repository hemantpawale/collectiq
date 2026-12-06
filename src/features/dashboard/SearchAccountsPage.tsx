import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAppMode } from '@/hooks/useAppMode';
import { ResponsiveCardList } from '@/components/mobile/ResponsiveCardList';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { Account } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function SearchAccountsPage({ mode }: { mode: 'AC' | 'CR' }) {
  const { isMobileApp } = useAppMode();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [items, setItems] = useState<Account[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const runSearch = async (q = query) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: Account[] }>(
        `/accounts?period=period&search=${encodeURIComponent(q)}&pageSize=30`,
      );
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSearch(searchParams.get('q') || '');
  }, [searchParams]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === 'AC' ? 'Search Account (AC)' : 'Search Customer Reference (CR)'}
        breadcrumbs={['Dashboard', mode === 'AC' ? 'Search AC' : 'Search CR']}
      />

      <Card data-tour="search-input" className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch();
          }}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-text-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                mode === 'AC'
                  ? 'Search by account number, customer name, or phone...'
                  : 'Search by CR number, customer name, or city...'
              }
              className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-sm text-text"
            />
          </div>
          <Button type="submit">Search</Button>
        </form>
      </Card>

      <Card data-tour="search-results" className="p-5">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No records found"
            description="Try searching with a different AC number, CR number, or customer name."
          />
        ) : isMobileApp ? (
          <ResponsiveCardList
            emptyText="No records found"
            items={items.map((acc) => ({
              id: acc.id,
              primary: `${mode === 'AC' ? acc.accountNumber : acc.crNumber} • ${acc.customerName}`,
              secondary: `${acc.bucket} • ${acc.disposition} • ${formatCurrency(acc.overdueAmount)}`,
              meta: `Ref: ${mode === 'AC' ? acc.crNumber : acc.accountNumber}`,
              status: acc.disposition,
              statusVariant: 'info',
              onClick: () => setSelectedAccountId(acc.id),
            }))}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">{mode === 'AC' ? 'Account #' : 'CR #'}</th>
                  <th className="py-2.5 pr-3 font-medium">Secondary Ref</th>
                  <th className="py-2.5 pr-3 font-medium">Customer</th>
                  <th className="py-2.5 pr-3 font-medium">Bucket</th>
                  <th className="py-2.5 pr-3 font-medium">DP Code</th>
                  <th className="py-2.5 pr-3 font-medium">Overdue</th>
                  <th className="py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((acc) => (
                  <tr
                    key={acc.id}
                    onClick={() => setSelectedAccountId(acc.id)}
                    className="cursor-pointer hover:bg-bg-muted/50"
                  >
                    <td className="py-3 pr-3 font-semibold text-primary">
                      {mode === 'AC' ? acc.accountNumber : acc.crNumber}
                    </td>
                    <td className="py-3 pr-3 text-text-muted">
                      {mode === 'AC' ? acc.crNumber : acc.accountNumber}
                    </td>
                    <td className="py-3 pr-3 font-medium text-text">{acc.customerName}</td>
                    <td className="py-3 pr-3">{acc.bucket}</td>
                    <td className="py-3 pr-3">
                      <Badge variant="info">{acc.disposition}</Badge>
                    </td>
                    <td className="py-3 pr-3 font-semibold tabular-nums">
                      {formatCurrency(acc.overdueAmount)}
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAccountId(acc.id);
                        }}
                      >
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AccountDetailDrawer
        accountIdOrNumber={selectedAccountId}
        onClose={() => setSelectedAccountId(null)}
        onMutated={() => void runSearch()}
      />
    </div>
  );
}
