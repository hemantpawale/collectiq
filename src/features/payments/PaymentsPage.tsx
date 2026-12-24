import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { Pencil, Plus, RotateCcw, Upload } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, FloatingInput, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { Account, PaymentBatch, PaymentRecord, PaymentReversalRecord } from '@/types';
import { formatCurrency } from '@/lib/utils';

type PaymentTab = 'paid-accounts' | 'paid-files' | 'reversals';

interface PaidAccountItem extends PaymentRecord {
  balance?: number;
  portfolioName?: string;
  paymentType?: 'Full' | 'Partial';
  canEditOrReverse?: boolean;
}

function resolveTab(pathname: string): PaymentTab {
  if (pathname.includes('paid-files')) return 'paid-files';
  if (pathname.includes('reversals')) return 'reversals';
  return 'paid-accounts';
}

export function PaymentsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const addToast = useUIStore((s) => s.addToast);

  const tab = resolveTab(location.pathname);
  const [loading, setLoading] = useState(true);
  const [paidAccounts, setPaidAccounts] = useState<PaidAccountItem[]>([]);
  const [totalConfirmed, setTotalConfirmed] = useState(0);
  const [batches, setBatches] = useState<PaymentBatch[]>([]);
  const [reversals, setReversals] = useState<PaymentReversalRecord[]>([]);
  const [search, setSearch] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  // Add Payment Modal
  const [adding, setAdding] = useState(false);
  const [eligibleAccounts, setEligibleAccounts] = useState<Account[]>([]);
  const [accLookup, setAccLookup] = useState('');
  const [formAccNum, setFormAccNum] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState<'UPI' | 'NEFT' | 'Card' | 'Cash' | 'Cheque'>('UPI');
  const [formRef, setFormRef] = useState('');
  const [formRemarks, setFormRemarks] = useState('');

  // Edit / Reversal Modal
  const [actionTarget, setActionTarget] = useState<{
    mode: 'edit' | 'reverse';
    payment: PaidAccountItem;
  } | null>(null);
  const [actionAmount, setActionAmount] = useState('');
  const [actionReason, setActionReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'paid-accounts') {
        const res = await apiFetch<{ payments: PaidAccountItem[]; totalConfirmedAmount: number }>(
          `/payments/paid-accounts?search=${encodeURIComponent(search)}`,
        );
        setPaidAccounts(res.payments);
        setTotalConfirmed(res.totalConfirmedAmount);
      } else if (tab === 'paid-files') {
        const res = await apiFetch<{ batches: PaymentBatch[] }>('/payments/batches');
        setBatches(res.batches);
      } else {
        const res = await apiFetch<{ reversals: PaymentReversalRecord[] }>('/payments/reversals');
        setReversals(res.reversals);
      }
    } catch (err) {
      addToast({
        title: 'Failed to load payments',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [tab, search, addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadEligible = async (q: string) => {
    const res = await apiFetch<{ accounts: Account[] }>(
      `/payments/eligible-accounts?search=${encodeURIComponent(q)}`,
    ).catch(() => ({ accounts: [] }));
    setEligibleAccounts(res.accounts);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(formAmount);
    if (!formAccNum.trim() || !Number.isFinite(amt) || amt <= 0) {
      addToast({ title: 'Enter a valid account and positive amount', variant: 'error' });
      return;
    }
    try {
      await apiFetch('/payments/record', {
        method: 'POST',
        body: JSON.stringify({
          accountNumber: formAccNum.trim(),
          amount: amt,
          mode: formMode,
          transactionRef: formRef.trim() || undefined,
          remarks: formRemarks.trim() || undefined,
          idempotencyKey: `pay-${formAccNum.trim()}-${amt}-${Date.now()}`,
        }),
      });
      addToast({ title: 'Confirmed payment recorded', variant: 'success' });
      setAdding(false);
      setFormAccNum('');
      setFormAmount('');
      setFormRef('');
      setFormRemarks('');
      await load();
    } catch (err) {
      addToast({
        title: 'Payment rejected',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleBatchFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
      const rows = rawRows.map((r) => ({
        accountNumber: String(r.accountNumber ?? r.account_no ?? r['Account No'] ?? '').trim(),
        amount: Number(r.amount ?? r.Amount ?? 0),
        mode: (String(r.mode ?? r.Mode ?? 'UPI') as 'UPI' | 'NEFT' | 'Card' | 'Cash' | 'Cheque'),
        transactionRef: r.transactionRef ? String(r.transactionRef) : undefined,
      }));
      const res = await apiFetch<{ batch: PaymentBatch }>('/payments/batches/import', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, dryRun: false, rows }),
      });
      addToast({
        title: `Batch imported (${res.batch.confirmedCount}/${res.batch.totalRows} confirmed)`,
        variant: 'success',
      });
      await load();
    } catch (err) {
      addToast({
        title: 'Batch import failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionTarget || actionReason.trim().length < 3) {
      addToast({ title: 'Reason (min 3 characters) is required', variant: 'error' });
      return;
    }
    try {
      if (actionTarget.mode === 'edit') {
        await apiFetch(`/payments/${actionTarget.payment.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            amount: Number(actionAmount),
            reason: actionReason.trim(),
          }),
        });
        addToast({ title: 'Payment corrected', variant: 'success' });
      } else {
        await apiFetch(`/payments/${actionTarget.payment.id}/reverse`, {
          method: 'POST',
          body: JSON.stringify({ reason: actionReason.trim() }),
        });
        addToast({ title: 'Payment reversed (no bank refund initiated)', variant: 'success' });
      }
      setActionTarget(null);
      setActionReason('');
      await load();
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payments & Collections"
        breadcrumbs={['Operations', 'Payments']}
        onRefresh={() => void load()}
        refreshing={loading}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                setAdding((v) => !v);
                void loadEligible('');
              }}
            >
              <Plus className="h-4 w-4" /> Add Payment
            </Button>
            {tab === 'paid-files' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border border-border bg-bg-surface px-3 py-1.5 text-xs font-medium hover:bg-bg-muted">
                <Upload className="h-3.5 w-3.5" /> Import Paid File
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleBatchFile} className="hidden" />
              </label>
            )}
          </div>
        }
      />

      {/* 3 Sub-views */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={tab === 'paid-accounts' ? 'primary' : 'outline'}
            onClick={() => navigate('/payments/paid-accounts')}
          >
            Paid Accounts
          </Button>
          <Button
            size="sm"
            variant={tab === 'paid-files' ? 'primary' : 'outline'}
            onClick={() => navigate('/payments/paid-files')}
          >
            Paid File List
          </Button>
          <Button
            size="sm"
            variant={tab === 'reversals' ? 'primary' : 'outline'}
            onClick={() => navigate('/payments/reversals')}
          >
            Payment Reversal
          </Button>
        </div>

        {tab === 'paid-accounts' && (
          <div className="flex items-center gap-3">
            <Badge variant="success">Confirmed Total: {formatCurrency(totalConfirmed)}</Badge>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, account..."
              className="min-h-[36px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
          </div>
        )}
      </div>

      {/* Add Payment Form */}
      {adding && (
        <Card className="space-y-3 p-5">
          <h3 className="text-sm font-semibold text-text">Record Confirmed Collection</h3>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={accLookup}
              onChange={(e) => {
                setAccLookup(e.target.value);
                void loadEligible(e.target.value);
              }}
              placeholder="Find eligible unpaid account..."
              className="min-h-[36px] w-64 rounded-control border border-border bg-bg-surface px-3 text-xs"
            />
            {eligibleAccounts.slice(0, 5).map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  setFormAccNum(acc.accountNumber);
                  setFormAmount(String(acc.overdueAmount));
                }}
                className="rounded-full border border-border px-2.5 py-1 text-[11px] hover:border-primary"
              >
                {acc.accountNumber} • {acc.customerName} (Due {formatCurrency(acc.overdueAmount)})
              </button>
            ))}
          </div>
          <form onSubmit={handleRecordPayment} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FloatingInput
              label="Account Number"
              value={formAccNum}
              onChange={(e) => setFormAccNum(e.target.value)}
              required
            />
            <FloatingInput
              label="Amount (₹)"
              type="number"
              min="0.01"
              step="0.01"
              value={formAmount}
              onChange={(e) => setFormAmount(e.target.value)}
              required
            />
            <select
              value={formMode}
              onChange={(e) => setFormMode(e.target.value as typeof formMode)}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="UPI">UPI</option>
              <option value="NEFT">NEFT</option>
              <option value="Card">Card</option>
              <option value="Cash">Cash</option>
              <option value="Cheque">Cheque</option>
            </select>
            <FloatingInput
              label="Transaction / Receipt Ref"
              value={formRef}
              onChange={(e) => setFormRef(e.target.value)}
            />
            <FloatingInput
              label="Remarks"
              value={formRemarks}
              onChange={(e) => setFormRemarks(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Button type="submit" className="flex-1">
                Confirm Collection
              </Button>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Edit / Reverse Modal Card */}
      {actionTarget && (
        <Card className="space-y-3 border-warning/40 p-5">
          <h3 className="text-sm font-semibold text-text">
            {actionTarget.mode === 'edit' ? 'Correct Payment Entry' : 'Reverse Confirmed Payment'} —{' '}
            {actionTarget.payment.receiptNo}
          </h3>
          {actionTarget.mode === 'reverse' && (
            <p className="text-xs text-text-muted">
              Reversing a collection restores the account balance and retains the original entry. No bank refund is
              initiated.
            </p>
          )}
          <form onSubmit={handleActionSubmit} className="flex flex-wrap items-end gap-3">
            {actionTarget.mode === 'edit' && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-muted">Corrected Amount (₹)</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={actionAmount}
                  onChange={(e) => setActionAmount(e.target.value)}
                  className="min-h-[38px] w-40 rounded-control border border-border bg-bg-surface px-3 text-xs"
                  required
                />
              </div>
            )}
            <div className="min-w-[240px] flex-1">
              <label className="mb-1 block text-[11px] font-medium text-text-muted">Reason (Required)</label>
              <input
                type="text"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Reason for correction/reversal..."
                className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3 text-xs"
                required
              />
            </div>
            <Button type="submit" size="sm" variant={actionTarget.mode === 'reverse' ? 'danger' : 'primary'}>
              Confirm {actionTarget.mode === 'edit' ? 'Correction' : 'Reversal'}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setActionTarget(null)}>
              Cancel
            </Button>
          </form>
        </Card>
      )}

      {/* Main Content */}
      <Card className="p-5">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : tab === 'paid-accounts' ? (
          paidAccounts.length === 0 ? (
            <EmptyState
              title="No confirmed paid accounts"
              description="Only confirmed, unreversed collections appear here. Use Add Payment to record a collection."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2.5 pr-3 font-medium">Receipt #</th>
                    <th className="py-2.5 pr-3 font-medium">Account #</th>
                    <th className="py-2.5 pr-3 font-medium">Customer</th>
                    <th className="py-2.5 pr-3 font-medium">Portfolio</th>
                    <th className="py-2.5 pr-3 font-medium">Mode</th>
                    <th className="py-2.5 pr-3 font-medium">Type</th>
                    <th className="py-2.5 pr-3 font-medium">Amount</th>
                    <th className="py-2.5 pr-3 font-medium">Balance</th>
                    <th className="py-2.5 pr-3 font-medium">Recorded By</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {paidAccounts.map((p) => (
                    <tr key={p.id} className="hover:bg-bg-muted/40">
                      <td
                        className="cursor-pointer py-2.5 pr-3 font-semibold text-primary"
                        onClick={() => setSelectedAccountId(p.accountNumber)}
                      >
                        {p.receiptNo}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{p.accountNumber}</td>
                      <td className="py-2.5 pr-3">{p.customerName}</td>
                      <td className="py-2.5 pr-3">{p.portfolioName || p.campaign || '—'}</td>
                      <td className="py-2.5 pr-3">{p.mode}</td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={p.paymentType === 'Full' ? 'success' : 'warning'}>
                          {p.paymentType || 'Partial'}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{formatCurrency(p.amount)}</td>
                      <td className="py-2.5 pr-3">{formatCurrency(p.balance ?? 0)}</td>
                      <td className="py-2.5 pr-3">{p.collectedBy}</td>
                      <td className="py-2.5 text-right">
                        {p.canEditOrReverse && (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setActionAmount(String(p.amount));
                                setActionReason('');
                                setActionTarget({ mode: 'edit', payment: p });
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setActionReason('');
                                setActionTarget({ mode: 'reverse', payment: p });
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-danger" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === 'paid-files' ? (
          batches.length === 0 ? (
            <EmptyState
              title="No paid batch files uploaded yet"
              description="Upload a CSV/XLSX payment file to validate and import batch collections."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2.5 pr-3 font-medium">Filename</th>
                    <th className="py-2.5 pr-3 font-medium">Upload Date</th>
                    <th className="py-2.5 pr-3 font-medium">Uploader</th>
                    <th className="py-2.5 pr-3 font-medium">Confirmed / Total</th>
                    <th className="py-2.5 pr-3 font-medium">Confirmed Amount</th>
                    <th className="py-2.5 font-medium">Validation Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {batches.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-3 font-medium">{b.fileName}</td>
                      <td className="py-2.5 pr-3 font-mono">{b.createdAt.slice(0, 10)}</td>
                      <td className="py-2.5 pr-3">{b.uploadedByName}</td>
                      <td className="py-2.5 pr-3">
                        {b.confirmedCount} / {b.totalRows}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{formatCurrency(b.confirmedAmount)}</td>
                      <td className="py-2.5">
                        <Badge variant={b.validationStatus === 'Validated' ? 'success' : 'warning'}>
                          {b.validationStatus}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : reversals.length === 0 ? (
          <EmptyState
            title="No payment reversals recorded"
            description="Linked payment reversals and corrections will appear here with actor, timestamp, and reason."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Timestamp</th>
                  <th className="py-2.5 pr-3 font-medium">Account #</th>
                  <th className="py-2.5 pr-3 font-medium">Original Amount</th>
                  <th className="py-2.5 pr-3 font-medium">Actor</th>
                  <th className="py-2.5 pr-3 font-medium">Reason</th>
                  <th className="py-2.5 font-medium">Resulting Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reversals.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-mono">{r.createdAt.slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2.5 pr-3 font-semibold">{r.accountNumber}</td>
                    <td className="py-2.5 pr-3">{formatCurrency(r.originalAmount)}</td>
                    <td className="py-2.5 pr-3">{r.actorName}</td>
                    <td className="py-2.5 pr-3">{r.reason}</td>
                    <td className="py-2.5">
                      <Badge variant={r.resultingStatus === 'Reversed' ? 'danger' : 'warning'}>
                        {r.resultingStatus}
                      </Badge>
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
        onMutated={() => void load()}
      />
    </div>
  );
}
