import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, Wrench } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, EmptyState, FloatingInput, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { EmployeeInvoice } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function InvoicesPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [invoices, setInvoices] = useState<EmployeeInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Dry-run reconciliation
  const [reconcileInfo, setReconcileInfo] = useState<{
    totalEmployeesChecked: number;
    missingCount: number;
  } | null>(null);

  // Add Employee with Invoice Billing Flow
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'Employee' | 'Agent' | 'FOS' | 'Manager'>('Employee');
  const [team, setTeam] = useState('Operations');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card' | 'NEFT' | 'Postpaid' | 'Manual'>('UPI');
  const [paymentConfirmed, setPaymentConfirmed] = useState(true);
  const [paymentRef, setPaymentRef] = useState('');
  const [onboardingKey, setOnboardingKey] = useState(() => `onb-${Date.now()}`);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<{ invoices: EmployeeInvoice[] }>(`/admin/invoices?${params.toString()}`);
      setInvoices(res.invoices);
    } catch (err) {
      addToast({ title: 'Failed to load invoices', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [search, fromDate, toDate, statusFilter, addToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDryRunReconcile = async () => {
    const res = await apiFetch<{ totalEmployeesChecked: number; missingCount: number }>(
      '/admin/invoices/reconcile-dry-run',
    );
    setReconcileInfo(res);
  };

  const handleRepairInvoices = async () => {
    const res = await apiFetch<{ repairedCount: number }>('/admin/invoices/repair', { method: 'POST' });
    addToast({ title: `Repaired ${res.repairedCount} missing invoice link(s)`, variant: 'success' });
    setReconcileInfo(null);
    await load();
  };

  const handleOnboardWithInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ invoice: EmployeeInvoice }>('/admin/employees/onboard-with-invoice', {
        method: 'POST',
        body: JSON.stringify({
          onboardingKey,
          name: name.trim(),
          email: email.trim(),
          role,
          team: team.trim() || 'Operations',
          paymentMethod,
          paymentConfirmed: paymentMethod === 'Postpaid' ? false : paymentConfirmed,
          paymentRef: paymentRef.trim() || `REF-${Date.now().toString().slice(-6)}`,
        }),
      });
      addToast({
        title: `Employee created & invoice ${res.invoice.invoiceNumber} persisted`,
        variant: 'success',
      });
      setOnboardingOpen(false);
      setName('');
      setEmail('');
      setPaymentRef('');
      setOnboardingKey(`onb-${Date.now()}`);
      await load();
    } catch (err) {
      addToast({
        title: 'Onboarding billing failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
      await load();
    }
  };

  const handleRetryProvision = async (invId: string) => {
    try {
      await apiFetch(`/admin/invoices/${invId}/retry-provision`, { method: 'POST' });
      addToast({ title: 'Employee activated without double charge', variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: 'Retry failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Administration — Employee Invoices & Billing"
        breadcrumbs={['System', 'Administration', 'Invoices']}
        onRefresh={() => void load()}
        refreshing={loading}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void handleDryRunReconcile()}>
              <Wrench className="h-3.5 w-3.5" /> Reconcile Missing Invoices
            </Button>
            <Button size="sm" onClick={() => setOnboardingOpen((v) => !v)}>
              <Plus className="h-3.5 w-3.5" /> Add Employee with Invoice
            </Button>
          </div>
        }
      />

      {reconcileInfo && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-warning/40 p-4 text-xs">
          <span>
            Checked <strong>{reconcileInfo.totalEmployeesChecked}</strong> staff records — found{' '}
            <strong>{reconcileInfo.missingCount}</strong> without linked invoices.
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setReconcileInfo(null)}>
              Close
            </Button>
            <Button size="sm" onClick={() => void handleRepairInvoices()} disabled={reconcileInfo.missingCount === 0}>
              Run Idempotent Repair
            </Button>
          </div>
        </Card>
      )}

      {onboardingOpen && (
        <Card className="space-y-3 p-5">
          <h3 className="text-sm font-semibold text-text">Add Employee → Invoice → Payment → Activation</h3>
          <form onSubmit={handleOnboardWithInvoice} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FloatingInput label="Employee Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <FloatingInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as typeof role)}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="Employee">Employee</option>
              <option value="Agent">Agent</option>
              <option value="FOS">FOS</option>
              <option value="Manager">Manager</option>
            </select>
            <FloatingInput label="Team" value={team} onChange={(e) => setTeam(e.target.value)} required />
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
              className="min-h-[42px] rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="UPI">UPI (Prepaid)</option>
              <option value="Card">Card (Prepaid)</option>
              <option value="NEFT">NEFT (Prepaid)</option>
              <option value="Manual">Manual Reference</option>
              <option value="Postpaid">Postpaid (Due Invoice)</option>
            </select>
            <FloatingInput label="Payment Reference" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
            {paymentMethod !== 'Postpaid' && (
              <label className="col-span-full flex items-center gap-2 text-xs text-text">
                <input
                  type="checkbox"
                  checked={paymentConfirmed}
                  onChange={(e) => setPaymentConfirmed(e.target.checked)}
                />
                Confirm prepaid payment verified before activating employee seat
              </label>
            )}
            <div className="col-span-full flex gap-2">
              <Button type="submit" size="sm">
                <CheckCircle2 className="h-3.5 w-3.5" /> Create Invoice &amp; Activate Employee
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setOnboardingOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice #, employee, ref..."
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          />
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="paid">Paid</option>
            <option value="postpaid_due">Postpaid Due</option>
            <option value="paid_pending_activation">Paid — Activation Pending</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </Card>

      <Card className="p-5">
        {loading ? (
          <Skeleton className="h-56 w-full" />
        ) : invoices.length === 0 ? (
          <EmptyState
            title="No employee billing invoices found"
            description="Onboard an employee with per-user billing or run Reconcile Missing Invoices."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Invoice #</th>
                  <th className="py-2.5 pr-3 font-medium">Employee</th>
                  <th className="py-2.5 pr-3 font-medium">Plan</th>
                  <th className="py-2.5 pr-3 font-medium">Method</th>
                  <th className="py-2.5 pr-3 font-medium">Paid / Due</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 pr-3 font-medium">Reference</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-primary">{inv.invoiceNumber}</td>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium">{inv.employeeName}</p>
                      <p className="text-[11px] text-text-muted">{inv.employeeEmail}</p>
                    </td>
                    <td className="py-2.5 pr-3">{inv.planName}</td>
                    <td className="py-2.5 pr-3">{inv.paymentMethod}</td>
                    <td className="py-2.5 pr-3">
                      {formatCurrency(inv.paidAmount)} / {formatCurrency(inv.dueAmount)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          inv.status === 'paid'
                            ? 'success'
                            : inv.status === 'paid_pending_activation' || inv.status === 'postpaid_due'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {inv.status.replace(/_/g, ' ')}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono">{inv.paymentRef || '—'}</td>
                    <td className="py-2.5 text-right">
                      {inv.status === 'paid_pending_activation' && (
                        <Button size="sm" variant="outline" onClick={() => void handleRetryProvision(inv.id)}>
                          <RefreshCw className="h-3.5 w-3.5" /> Retry Provisioning
                        </Button>
                      )}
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
