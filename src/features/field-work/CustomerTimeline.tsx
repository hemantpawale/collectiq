import { useCallback, useEffect, useState } from 'react';
import { Calendar, Clock, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { FieldVisitDetailUpdate, FieldVisitListItem } from '@/types';
import { FIELD_STATUS_META } from './fieldStatusMeta';

interface TimelineVisit extends FieldVisitListItem {
  feedbackNotes: string;
  detailUpdates: FieldVisitDetailUpdate[];
}

export function CustomerTimeline({
  customerId,
  onSelectVisit,
}: {
  customerId: string | null;
  onSelectVisit: (visitId: string) => void;
}) {
  const [customer, setCustomer] = useState<{
    id: string;
    accountNumber: string;
    customerName: string;
    phoneMasked: string;
    lastFieldStatus: string | null;
  } | null>(null);
  const [visits, setVisits] = useState<TimelineVisit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ customer: typeof customer; visits: TimelineVisit[] }>(
        `/agency/customers/${encodeURIComponent(customerId)}/field-history`,
      );
      setCustomer(res.customer);
      setVisits(res.visits);
    } catch {
      setError('Unable to load customer field history.');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!customerId) {
    return (
      <Card className="p-8">
        <EmptyState
          title="Select a customer from the Feedback tab"
          description="Click any visit row and choose 'Full Timeline' to inspect the chronological field history for that customer."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {customer && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
          <div>
            <h3 className="text-sm font-bold text-text">
              {customer.customerName} ({customer.accountNumber})
            </h3>
            <p className="font-mono text-text-muted">Phone: {customer.phoneMasked}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </Card>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : error ? (
        <Card className="flex items-center justify-between border-danger/30 bg-danger-soft p-4 text-xs text-danger-fg">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
        </Card>
      ) : visits.length === 0 ? (
        <Card className="p-6">
          <EmptyState title="No field visits recorded" description="No field visit history exists for this customer yet." />
        </Card>
      ) : (
        <div className="space-y-3">
          {visits.map((v) => (
            <Card
              key={v.id}
              className="cursor-pointer space-y-2 p-4 text-xs transition hover:border-primary"
              onClick={() => onSelectVisit(v.id)}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={FIELD_STATUS_META[v.customerStatus]?.variant || 'neutral'}>
                    {FIELD_STATUS_META[v.customerStatus]?.label || v.customerStatus}
                  </Badge>
                  <span className="font-semibold text-text">{v.employeeName}</span>
                </div>
                <span className="flex items-center gap-1 font-mono text-[11px] text-text-muted">
                  <Calendar className="h-3 w-3" /> {new Date(v.visitedAt).toLocaleString()}
                </span>
              </div>
              <p className="text-text-secondary">{v.feedbackNotes}</p>
              {v.detailUpdates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {v.detailUpdates.map((u) => (
                    <span key={u.id} className="rounded bg-amber-100 px-2 py-0.5 text-[11px] text-amber-900">
                      {u.fieldName}: {u.oldValue || '—'} → {u.newValue}
                    </span>
                  ))}
                </div>
              )}
              {v.ptpDate && (
                <p className="flex items-center gap-1 text-[11px] text-primary">
                  <Clock className="h-3 w-3" /> PTP: {v.ptpDate}
                </p>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
