import { useEffect, useState } from 'react';
import { Clock, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { HistoryEvent } from '@/types';
import { formatTimeAgo } from '@/lib/utils';

const TYPES = ['All', 'Call', 'PTP', 'Payment', 'FOS Visit', 'SMS/OBD', 'Allocation', 'Escalation'];

export function HistoryPage() {
  const [events, setEvents] = useState<HistoryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('All');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ history: HistoryEvent[] }>(
        `/history?type=${encodeURIComponent(type)}&search=${encodeURIComponent(search)}`,
      );
      setEvents(res.history);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [type]);

  return (
    <div className="space-y-6">
      <PageHeader title="Activity & Audit History" breadcrumbs={['Operations', 'History']} />

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`min-h-[36px] rounded-full border px-3 text-xs font-medium transition-colors ${
                  type === t
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-bg-surface text-text-secondary hover:bg-bg-muted'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
            className="relative w-full sm:w-64"
          >
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account or actor..."
              className="min-h-[40px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3 text-xs"
            />
          </form>
        </div>
      </Card>

      <Card data-tour="history-list" className="p-5">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            title="No audit activity found"
            description="Calls, PTP updates, payment receipts, allocations, and escalations will appear chronologically here."
          />
        ) : (
          <ol className="relative space-y-4 border-l border-border pl-6">
            {events.map((ev) => (
              <li key={ev.id} className="relative">
                <span className="absolute -left-[31px] top-1 flex h-4 w-4 items-center justify-center rounded-full border border-primary bg-bg-surface">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedAccountId(ev.accountNumber)}
                  className="w-full rounded-xl border border-border bg-bg/50 p-3.5 text-left transition-colors hover:border-primary"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="primary">{ev.type}</Badge>
                      <span className="text-xs font-semibold text-primary">{ev.accountNumber}</span>
                      <span className="text-xs text-text-muted">• {ev.customerName}</span>
                    </div>
                    <span className="flex items-center gap-1 text-[11px] text-text-muted">
                      <Clock className="h-3 w-3" />
                      {formatTimeAgo(ev.timestamp)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-text-secondary">{ev.summary}</p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    Actor: {ev.actor} ({ev.actorRole})
                  </p>
                </button>
              </li>
            ))}
          </ol>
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
