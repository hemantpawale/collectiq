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
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Card, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { AccountDetailDrawer } from '@/components/drawers/AccountDetailDrawer';
import { apiFetch } from '@/services/api';
import { PaymentRecord } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function PaymentsPage() {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [chart, setChart] = useState<{ label: string; collected: number; target: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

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
      />

      <Card className="p-5">
        <h2 className="mb-1 text-base font-semibold text-text">Collection vs Target (₹ Lakhs)</h2>
        <p className="mb-4 text-xs text-text-muted">Weekly recovery performance against target</p>
        {loading ? (
          <Skeleton className="h-64 w-full" />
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

      <Card className="p-5">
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
