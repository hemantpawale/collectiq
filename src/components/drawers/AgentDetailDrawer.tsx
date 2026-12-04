import { useEffect, useState } from 'react';
import { Badge, Drawer, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { Account, AgentPerformance, HistoryEvent } from '@/types';
import { formatCompactCurrency, formatCurrency, formatTimeAgo } from '@/lib/utils';

interface AgentDetailDrawerProps {
  agentIdOrName: string | null;
  onClose: () => void;
  onSelectAccount: (accountNumber: string) => void;
}

export function AgentDetailDrawer({
  agentIdOrName,
  onClose,
  onSelectAccount,
}: AgentDetailDrawerProps) {
  const [data, setData] = useState<{
    agent: AgentPerformance;
    assignedAccounts: Account[];
    recentActivity: HistoryEvent[];
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!agentIdOrName) {
      setData(null);
      return;
    }
    setLoading(true);
    apiFetch<{
      agent: AgentPerformance;
      assignedAccounts: Account[];
      recentActivity: HistoryEvent[];
    }>(`/agents/${encodeURIComponent(agentIdOrName)}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [agentIdOrName]);

  return (
    <Drawer
      open={Boolean(agentIdOrName)}
      onClose={onClose}
      title={data ? `Agent: ${data.agent.name}` : 'Agent Details'}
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
              <p className="text-text-muted">Team / Status</p>
              <p className="font-semibold text-text">{data.agent.team}</p>
              <Badge variant={data.agent.status === 'Available' ? 'success' : 'warning'}>
                {data.agent.status}
              </Badge>
            </div>
            <div>
              <p className="text-text-muted">Collected</p>
              <p className="text-base font-bold text-emerald-600">
                {formatCompactCurrency(data.agent.collectedAmount)}
              </p>
            </div>
            <div>
              <p className="text-text-muted">Calls / PTPs / CBKs</p>
              <p className="font-semibold">
                {data.agent.callsHandled} / {data.agent.ptpCount} / {data.agent.cbkCount}
              </p>
            </div>
            <div>
              <p className="text-text-muted">Conversion / AHT</p>
              <p className="font-semibold">
                {data.agent.conversionRate}% • {data.agent.avgHandleTimeSec}s
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-semibold text-text">
              Assigned Accounts ({data.assignedAccounts.length})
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
                    <p className="text-text-muted">{acc.customerName} • {acc.bucket}</p>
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
            <h3 className="mb-2 font-semibold text-text">Recent Activity</h3>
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
