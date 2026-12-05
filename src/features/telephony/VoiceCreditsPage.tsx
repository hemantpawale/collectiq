import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { exportToCsv, exportToExcel } from '@/lib/utils';

type RangePreset = 'today' | 'week' | 'month' | 'custom';

interface PerAdminUsage {
  userId: string;
  agencyId: string | null;
  name: string;
  email: string;
  role: string;
  assignedMobileNumber: string;
  assignedNumberId: string | null;
  totalCalls: number;
  totalDurationSec: number;
  totalCreditsUsedInr: number;
  avgCostPerCallInr: number;
}

interface PerAgencyUsage {
  agencyId: string;
  agencyName: string;
  status: string;
  maxSeats: number;
  usedSeats: number;
  assignedNumbersCount: number;
  totalCalls: number;
  totalDurationSec: number;
  totalCreditsUsedInr: number;
  avgCostPerCallInr: number;
  employees: PerAdminUsage[];
}

interface VobizTx {
  id: string;
  type: string;
  amount: number;
  currency: string;
  description: string;
  status: string;
  createdAt: string;
}

interface CreditsUsageResponse {
  range: { fromDate: string; toDate: string; preset: string };
  balance: {
    availableBalance: number;
    reservedFunds: number;
    promotionalBalance: number;
    currency: string;
    lowBalanceThreshold: number;
    configuredThreshold: number;
    status: string;
  };
  totalCreditsUsed: number;
  lowCreditAlert: boolean;
  perAgency: PerAgencyUsage[];
  perAdmin: PerAdminUsage[];
  transactions: VobizTx[];
  vobizError: string | null;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export function VoiceCreditsPage() {
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin = user?.role === 'Super Admin';
  const addToast = useUIStore((s) => s.addToast);
  const setConfig = useTelephonyStore((s) => s.setConfig);

  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const [range, setRange] = useState<RangePreset>('month');
  const [fromDate, setFromDate] = useState(monthAgo);
  const [toDate, setToDate] = useState(today);
  const [data, setData] = useState<CreditsUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [thresholdInput, setThresholdInput] = useState('100');
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [expandedAgencyIds, setExpandedAgencyIds] = useState<Record<string, boolean>>({ 'ag-1': true });

  const toggleAgencyExpand = (agencyId: string) => {
    setExpandedAgencyIds((prev) => ({ ...prev, [agencyId]: !prev[agencyId] }));
  };

  const load = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ range });
      if (range === 'custom') {
        params.set('from', fromDate);
        params.set('to', toDate);
      }
      const res = await apiFetch<CreditsUsageResponse>(`/telephony/credits-usage?${params.toString()}`);
      setData(res);
      setThresholdInput(String(res.balance.configuredThreshold));
      const storeState = useTelephonyStore.getState();
      setConfig({
        providerMode: storeState.providerMode,
        numbers: storeState.numbers,
        assignedMobileNumber: storeState.assignedMobileNumber,
        canEditCallerId: storeState.canEditCallerId,
        walletBalanceInr: res.balance.availableBalance,
        lowWalletWarningInr: res.balance.configuredThreshold,
      });
    } catch (err) {
      addToast({
        title: 'Failed to load voice credits',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, range, fromDate, toDate, addToast, setConfig]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.max(0, Number(thresholdInput) || 0);
    setSavingThreshold(true);
    try {
      await apiFetch('/telephony/compliance', {
        method: 'PATCH',
        body: JSON.stringify({ lowWalletWarningInr: val }),
      });
      addToast({ title: `Low Credit Alert Threshold set to ₹${val}`, variant: 'success' });
      void load();
    } catch (err) {
      addToast({
        title: 'Could not update threshold',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setSavingThreshold(false);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Voice Credits & Usage" breadcrumbs={['System', 'Voice Credits']} />
        <Card className="flex items-center gap-3 p-6 text-sm text-text-secondary">
          <Lock className="h-5 w-5 text-danger" />
          <span>Access restricted: Voice Credits &amp; Usage Monitoring is only available to Super Admin.</span>
        </Card>
      </div>
    );
  }

  const exportRows = (data?.perAdmin || []).map((a) => ({
    AdminName: a.name,
    Email: a.email,
    Role: a.role,
    AssignedMobile: a.assignedMobileNumber,
    TotalCalls: a.totalCalls,
    TotalDuration: formatDuration(a.totalDurationSec),
    TotalCreditsUsedINR: a.totalCreditsUsedInr,
    AvgCostPerCallINR: a.avgCostPerCallInr,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1">
          <PageHeader
            title="Voice Credits & Usage Monitoring"
            breadcrumbs={['System', 'Voice Credits']}
            onRefresh={() => void load()}
            refreshing={loading}
          />
        </div>
        <Button onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh Balance
        </Button>
      </div>

      {data?.lowCreditAlert && (
        <Card className="flex items-center gap-3 border-warning/40 bg-warning-soft p-4 text-xs font-medium text-warning-fg">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span>
            Low Voice Credits: Your available balance is ₹{data.balance.availableBalance.toFixed(2)}. Please recharge your VOBIZ account to avoid call interruptions.
          </span>
        </Card>
      )}

      {/* KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-text-muted">Available Balance</p>
              <Wallet className="h-4 w-4 text-primary" />
            </div>
            <p className="mt-2 text-2xl font-bold text-text">
              ₹{(data?.balance.availableBalance ?? 0).toFixed(2)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Currency: {data?.balance.currency || 'INR'} • Status: {data?.balance.status || 'active'}
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-text-muted">Reserved / In-Progress Funds</p>
            <p className="mt-2 text-2xl font-bold text-text">
              ₹{(data?.balance.reservedFunds ?? 0).toFixed(2)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              Held for active concurrent calls
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-text-muted">Total Credits Used ({range})</p>
            <p className="mt-2 text-2xl font-bold text-primary">
              ₹{(data?.totalCreditsUsed ?? 0).toFixed(2)}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              {data?.range.fromDate} → {data?.range.toDate}
            </p>
          </Card>

          <Card className="p-5">
            <p className="text-xs font-medium text-text-muted">Low Credit Alert Threshold</p>
            <form onSubmit={handleSaveThreshold} className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={thresholdInput}
                onChange={(e) => setThresholdInput(e.target.value)}
                aria-label="Low Credit Alert Threshold (INR)"
                className="min-h-[38px] w-full rounded-lg border border-border bg-bg-muted px-2.5 text-sm font-semibold text-text"
              />
              <Button type="submit" size="sm" disabled={savingThreshold}>
                Save
              </Button>
            </form>
            <p className="mt-1 text-[11px] text-text-muted">
              VOBIZ threshold: ₹{data?.balance.lowBalanceThreshold ?? 50}
            </p>
          </Card>
        </div>
      )}

      {/* Date Range Filter & Export */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-text-muted">Date Range</label>
              <div className="inline-flex rounded-control border border-border bg-bg p-1">
                {(
                  [
                    { id: 'today', label: 'Today' },
                    { id: 'week', label: 'This Week' },
                    { id: 'month', label: 'This Month' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRange(item.id)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-medium ${
                      range === item.id ? 'bg-primary text-primary-foreground' : 'text-text-secondary'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {range === 'custom' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">From</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-muted">To</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="min-h-[40px] rounded-control border border-border bg-bg-surface px-3 text-xs"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                exportToCsv(exportRows, `solvance-voice-credits-${range}`);
                addToast({ title: 'CSV exported', variant: 'success' });
              }}
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                exportToExcel(exportRows, `solvance-voice-credits-${range}`, 'AdminUsage');
                addToast({ title: 'Excel exported', variant: 'success' });
              }}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-success-fg" /> Excel
            </Button>
          </div>
        </div>
      </Card>

      {/* Per-Agency & Per-Employee Voice Call Credit Breakdown */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-text">
              <Building2 className="h-4 w-4 text-primary" />
              Per-Agency &amp; Employee Credit Breakdown ({data?.perAgency?.length ?? 0} Agencies)
            </h2>
            <p className="text-xs text-text-muted">
              Click an agency row to drill down into individual employees and their assigned DID numbers.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2.5 pr-3 font-medium">Agency / Employee</th>
                <th className="py-2.5 pr-3 font-medium">Role / Seats</th>
                <th className="py-2.5 pr-3 font-medium">Assigned DID</th>
                <th className="py-2.5 pr-3 text-right font-medium">Total Calls</th>
                <th className="py-2.5 pr-3 text-right font-medium">Total Duration</th>
                <th className="py-2.5 pr-3 text-right font-medium">Credits Used</th>
                <th className="py-2.5 text-right font-medium">Avg Cost / Call</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(data?.perAgency ?? []).map((ag) => {
                const isExpanded = Boolean(expandedAgencyIds[ag.agencyId]);
                return (
                  <Fragment key={ag.agencyId}>
                    <tr
                      onClick={() => toggleAgencyExpand(ag.agencyId)}
                      className="cursor-pointer bg-bg-muted/30 font-medium hover:bg-bg-muted/70"
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-primary" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-text-muted" />
                          )}
                          <div>
                            <p className="font-semibold text-text">{ag.agencyName}</p>
                            <p className="text-[11px] text-text-muted">
                              {ag.employees.length} users • {ag.assignedNumbersCount} DIDs
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={ag.status === 'active' ? 'success' : 'danger'}>
                          {ag.usedSeats}/{ag.maxSeats} seats
                        </Badge>
                      </td>
                      <td className="py-3 pr-3 text-[11px] text-text-muted">Agency Aggregate</td>
                      <td className="py-3 pr-3 text-right tabular-nums">{ag.totalCalls}</td>
                      <td className="py-3 pr-3 text-right tabular-nums">
                        {formatDuration(ag.totalDurationSec)}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums font-bold text-primary">
                        ₹{ag.totalCreditsUsedInr.toFixed(2)}
                      </td>
                      <td className="py-3 text-right tabular-nums">₹{ag.avgCostPerCallInr.toFixed(2)}</td>
                    </tr>
                    {isExpanded &&
                      ag.employees.map((emp) => (
                        <tr key={emp.userId} className="bg-bg-surface hover:bg-bg-muted/40">
                          <td className="py-2.5 pl-9 pr-3">
                            <p className="font-medium text-text">{emp.name}</p>
                            <p className="text-[11px] text-text-muted">{emp.email}</p>
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge variant="primary">{emp.role}</Badge>
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-[11px]">
                            {emp.assignedMobileNumber}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">{emp.totalCalls}</td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {formatDuration(emp.totalDurationSec)}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums font-semibold text-text">
                            ₹{emp.totalCreditsUsedInr.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums">
                            ₹{emp.avgCostPerCallInr.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Recent VOBIZ Debit Transactions */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text">
            Recent VOBIZ Transactions ({data?.transactions.length ?? 0})
          </h2>
          <Badge variant="info">Source: Live VOBIZ API</Badge>
        </div>
        {!data?.transactions.length ? (
          <p className="text-xs text-text-muted">No VOBIZ transactions found for the account yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Description</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 text-right font-medium">Amount</th>
                  <th className="py-2 text-right font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3">
                      <Badge variant={tx.type.includes('debit') ? 'warning' : 'success'}>{tx.type}</Badge>
                    </td>
                    <td className="py-2.5 pr-3">{tx.description}</td>
                    <td className="py-2.5 pr-3">{tx.status}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                      ₹{tx.amount.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right text-[11px] text-text-muted">
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
