import { useEffect, useState } from 'react';
import { Battery, MapPin, Phone } from 'lucide-react';
import { Badge, Drawer, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { Account, FosOfficer, HistoryEvent } from '@/types';
import { formatCurrency, formatTimeAgo } from '@/lib/utils';

interface FosDetailDrawerProps {
  fosId: string | null;
  onClose: () => void;
  onSelectAccount: (accountNumber: string) => void;
}

export function FosDetailDrawer({
  fosId,
  onClose,
  onSelectAccount,
}: FosDetailDrawerProps) {
  const [data, setData] = useState<{
    officer: FosOfficer;
    assignedAccounts: Account[];
    recentActivity: HistoryEvent[];
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!fosId) {
      setData(null);
      return;
    }
    setLoading(true);
    apiFetch<{
      officer: FosOfficer;
      assignedAccounts: Account[];
      recentActivity: HistoryEvent[];
    }>(`/field-work/${encodeURIComponent(fosId)}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [fosId]);

  return (
    <Drawer
      open={Boolean(fosId)}
      onClose={onClose}
      title={data ? `FOS: ${data.officer.name}` : 'Field Officer Details'}
    >
      {loading || !data ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-bg p-4">
            <div>
              <p className="text-text-muted">Zone &amp; Status</p>
              <p className="flex items-center gap-1 font-semibold">
                <MapPin className="h-3.5 w-3.5 text-primary" /> {data.officer.zone}
              </p>
              <Badge variant="primary">{data.officer.status}</Badge>
            </div>
            <div>
              <p className="text-text-muted">Collected Today</p>
              <p className="text-base font-bold text-emerald-600">
                {formatCurrency(data.officer.collectedToday)}
              </p>
            </div>
            <div>
              <p className="text-text-muted">Visits / Assigned</p>
              <p className="font-semibold">
                {data.officer.visitedToday} / {data.officer.assignedAccounts}
              </p>
            </div>
            <div>
              <p className="text-text-muted">GPS / Battery</p>
              <p className="font-medium">
                {data.officer.lat}, {data.officer.lng}
              </p>
              <p className="flex items-center gap-1 text-text-muted">
                <Battery className="h-3 w-3" /> {data.officer.batteryPct}% • <Phone className="h-3 w-3" /> {data.officer.phone}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-text">
              Assigned Field Accounts ({data.assignedAccounts.length})
            </h3>
            <div className="space-y-2">
              {data.assignedAccounts.slice(0, 12).map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc.accountNumber)}
                  className="flex w-full items-center justify-between rounded-lg border border-border p-2.5 text-left hover:border-primary"
                >
                  <div>
                    <p className="font-semibold text-primary">{acc.accountNumber}</p>
                    <p className="text-text-muted">{acc.customerName} • {acc.city}</p>
                  </div>
                  <div className="text-right">
                    <Badge variant="info">{acc.disposition}</Badge>
                    <p className="mt-1 font-semibold">{formatCurrency(acc.overdueAmount)}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-text">Today&apos;s Field Activity</h3>
            <div className="space-y-2">
              {data.recentActivity.map((ev) => (
                <div key={ev.id} className="rounded-lg border border-border p-2.5">
                  <div className="flex justify-between font-medium">
                    <span>{ev.type}</span>
                    <span className="text-text-muted">{formatTimeAgo(ev.timestamp)}</span>
                  </div>
                  <p className="mt-1 text-text-secondary">{ev.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
