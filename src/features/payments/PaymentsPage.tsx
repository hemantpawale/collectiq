import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, FloatingInput, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { PaymentRecord } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function PaymentsPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [chart, setChart] = useState<{ label: string; collected: number; target: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [accountNumber, setAccountNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'UPI' | 'NEFT' | 'Cash' | 'Cheque'>('UPI');
  const [receiptNo, setReceiptNo] = useState('');

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!accountNumber.trim() || !customerName.trim() || !Number.isFinite(amt) || amt <= 0) return;
    await apiFetch('/payments', {
      method: 'POST',
      body: JSON.stringify({
        accountNumber: accountNumber.trim(),
        customerName: customerName.trim(),
        amount: amt,
        mode,
        receiptNo: receiptNo.trim() || undefined,
      }),
    });
    setAccountNumber('');
    setCustomerName('');
    setAmount('');
    setReceiptNo('');
    setCreating(false);
    addToast({ title: 'Payment receipt recorded', variant: 'success' });
    void load();
  };

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        payments: PaymentRecord[];
        collectionVsTarget: { label: string; collected: number; target: number }[];
      }>('/payments');
      setPayments(res.payments);
      setChart(res.collectionVsTarget);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments & Reconciliation"
        breadcrumbs={['Operations', 'Payments']}
        onRefresh={() => void load()}
        refreshing={loading}
        actions={
          <Button size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus className="h-4 w-4" /> Record Payment
          </Button>
        }
      />

      {creating && (
        <Card data-tour="payments-content" className="p-5">
          <form onSubmit={handleRecordPayment} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FloatingInput label="Account Number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} required />
            <FloatingInput label="Customer Name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
            <FloatingInput label="Amount (₹)" type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            <div>
              <select
                aria-label="Payment mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as 'UPI' | 'NEFT' | 'Cash' | 'Cheque')}
                className="min-h-[42px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm"
              >
                <option value="UPI">UPI</option>
                <option value="NEFT">NEFT / RTGS</option>
                <option value="Cash">Cash</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
            <FloatingInput label="Receipt # (Optional)" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} />
            <div className="flex items-center gap-2">
              <Button type="submit" className="flex-1">Save Receipt</Button>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <Card data-tour="payments-content" className="p-5">
        <h2 className="mb-1 text-base font-semibold text-text">Collection vs Target (₹ Lakhs)</h2>
        <p className="mb-4 text-xs text-text-muted">Weekly recovery performance against target</p>
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : chart.length === 0 ? (
          <div className="flex h-64 items-center justify-center">
            <EmptyState
              title="No collection chart data yet"
              description="Record borrower payments to track weekly collections against portfolio targets."
            />
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--muted-foreground)" fontSize={12} />
                <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface)',
                    color: 'var(--foreground)',
                  }}
                />
                <Legend />
                <Bar dataKey="collected" name="Collected (₹L)" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="target" name="Target (₹L)" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card data-tour="payments-content" className="p-5">
        {payments.length === 0 ? (
          <EmptyState
            title="No payment receipts recorded yet"
            description="Collected UPI, NEFT, Cash, and Cheque payments from your agency borrowers will appear here."
          />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2.5 pr-3 font-medium">Receipt #</th>
                <th className="py-2.5 pr-3 font-medium">Account #</th>
                <th className="py-2.5 pr-3 font-medium">Customer</th>
                <th className="py-2.5 pr-3 font-medium">Mode</th>
                <th className="py-2.5 pr-3 font-medium">Status</th>
                <th className="py-2.5 pr-3 font-medium">Collected By</th>
                <th className="py-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {payments.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => setSelectedAccountId(p.accountNumber)}
                  className="cursor-pointer hover:bg-bg-muted/50"
                >
                  <td className="py-3 pr-3 font-semibold text-primary">{p.receiptNo}</td>
                  <td className="py-3 pr-3">{p.accountNumber}</td>
                  <td className="py-3 pr-3 font-medium">{p.customerName}</td>
                  <td className="py-3 pr-3">{p.mode}</td>
                  <td className="py-3 pr-3">
                    <Badge
                      variant={
                        p.status === 'Cleared'
                          ? 'success'
                          : p.status === 'Bounced'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {p.status}
                    </Badge>
                  </td>
                  <td className="py-3 pr-3">{p.collectedBy}</td>
                  <td className="py-3 text-right font-semibold tabular-nums">
                    {formatCurrency(p.amount)}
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
