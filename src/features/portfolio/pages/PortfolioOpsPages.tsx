import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Archive,
  Copy,
  Download,
  Eye,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { formatCurrency } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import { Account, AllocationBatch, PortfolioConfig, RevertPolicy, RevertPolicyRun } from '@/types';

interface AgentOption {
  id: string;
  name: string;
  team: string;
  role: string;
}

export function TransferAccountsPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [batches, setBatches] = useState<AllocationBatch[]>([]);
  const [preview, setPreview] = useState<{ count: number; totalAmount: number } | null>(null);

  const [form, setForm] = useState({
    sourcePortfolioId: '',
    sourceAgentId: '',
    targetPortfolioId: '',
    targetAgentId: '',
    bucket: '',
    state: '',
    dpdMin: '',
    dpdMax: '',
    amountMin: '',
    amountMax: '',
    accountNumbersText: '',
  });

  const load = useCallback(async () => {
    const [pfRes, bRes] = await Promise.all([
      apiFetch<{ portfolios: PortfolioConfig[]; agents: AgentOption[] }>('/portfolio-settings/portfolios?pageSize=200'),
      apiFetch<{ batches: AllocationBatch[] }>('/portfolio-settings/batches'),
    ]);
    setPortfolios(pfRes.portfolios);
    setAgents(pfRes.agents);
    setBatches(bRes.batches.filter((b) => b.type === 'transfer'));
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const buildPayload = () => {
    const acList = form.accountNumbersText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      sourcePortfolioId: form.sourcePortfolioId || undefined,
      sourceAgentId: form.sourceAgentId || undefined,
      targetPortfolioId: form.targetPortfolioId || undefined,
      targetAgentId: form.targetAgentId || undefined,
      bucket: form.bucket || undefined,
      state: form.state || undefined,
      dpdMin: form.dpdMin,
      dpdMax: form.dpdMax,
      amountMin: form.amountMin,
      amountMax: form.amountMax,
      accountNumbers: acList.length > 0 ? acList : undefined,
    };
  };

  const handleUploadAcList = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
    const nums = rows
      .map((r) => String(r.account_no ?? r.accountNumber ?? Object.values(r)[0] ?? '').trim())
      .filter(Boolean);
    setForm((f) => ({ ...f, accountNumbersText: nums.join(', ') }));
    addToast({ title: `Loaded ${nums.length} account numbers`, variant: 'success' });
  };

  const handlePreview = async () => {
    try {
      const res = await apiFetch<{ count: number; totalAmount: number }>('/portfolio-settings/transfer/preview', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      setPreview(res);
    } catch (err) {
      addToast({ title: 'Preview failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleTransfer = async () => {
    try {
      const res = await apiFetch<{ transferredCount: number }>('/portfolio-settings/transfer', {
        method: 'POST',
        body: JSON.stringify(buildPayload()),
      });
      addToast({ title: `Transferred ${res.transferredCount} account(s)`, variant: 'success' });
      setPreview(null);
      await load();
    } catch (err) {
      addToast({ title: 'Transfer failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleUndo = async (batchId: string) => {
    try {
      const res = await apiFetch<{ restoredCount: number }>(`/portfolio-settings/batches/${batchId}/undo`, {
        method: 'POST',
      });
      addToast({ title: `Undid batch (${res.restoredCount} accounts restored)`, variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: 'Undo failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transfer Accounts"
        description="Move accounts between portfolios or agents with batch history and one-click Undo."
        breadcrumbs={['Portfolio Settings', 'Transfer Accounts']}
      />

      <Card className="space-y-4 p-5 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block font-medium text-text-muted">Source Portfolio</label>
            <select
              value={form.sourcePortfolioId}
              onChange={(e) => setForm((f) => ({ ...f, sourcePortfolioId: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            >
              <option value="">Any Portfolio</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Source Agent</label>
            <select
              value={form.sourceAgentId}
              onChange={(e) => setForm((f) => ({ ...f, sourceAgentId: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            >
              <option value="">Any Agent</option>
              <option value="UNASSIGNED">Unassigned Pool</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Target Portfolio</label>
            <select
              value={form.targetPortfolioId}
              onChange={(e) => setForm((f) => ({ ...f, targetPortfolioId: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            >
              <option value="">Keep Current Portfolio</option>
              {portfolios.filter((p) => p.status !== 'Archived').map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Target Agent</label>
            <select
              value={form.targetAgentId}
              onChange={(e) => setForm((f) => ({ ...f, targetAgentId: e.target.value }))}
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
            >
              <option value="">Keep Current Agent</option>
              <option value="UNASSIGNED">Return to Unassigned Pool</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <input placeholder="Bucket (e.g. B1)" value={form.bucket} onChange={(e) => setForm((f) => ({ ...f, bucket: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input placeholder="State (e.g. MH)" value={form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="DPD Min" value={form.dpdMin} onChange={(e) => setForm((f) => ({ ...f, dpdMin: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="DPD Max" value={form.dpdMax} onChange={(e) => setForm((f) => ({ ...f, dpdMax: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="Amt Min" value={form.amountMin} onChange={(e) => setForm((f) => ({ ...f, amountMin: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="Amt Max" value={form.amountMax} onChange={(e) => setForm((f) => ({ ...f, amountMax: e.target.value }))} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="font-medium text-text-muted">Or Paste / Upload Account Numbers</label>
            <label className="inline-flex cursor-pointer items-center gap-1 text-primary hover:underline">
              <Upload className="h-3 w-3" /> Upload Excel/CSV
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleUploadAcList} />
            </label>
          </div>
          <textarea
            rows={2}
            value={form.accountNumbersText}
            onChange={(e) => setForm((f) => ({ ...f, accountNumbersText: e.target.value }))}
            placeholder="AC-1001, AC-1002, ..."
            className="w-full rounded-control border border-border bg-bg-surface p-2 font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={handlePreview}>Preview Count</Button>
            {preview && (
              <Badge variant="primary">
                Matched: {preview.count} accounts ({formatCurrency(preview.totalAmount)})
              </Badge>
            )}
          </div>
          <Button size="sm" onClick={handleTransfer}>Confirm Transfer</Button>
        </div>
      </Card>

      <Card className="p-4 text-xs">
        <h3 className="mb-3 font-semibold text-text">Transfer Batch History</h3>
        {batches.length === 0 ? (
          <p className="text-text-muted">No transfer batches yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3">Batch ID</th>
                  <th className="py-2 pr-3">Accounts</th>
                  <th className="py-2 pr-3">Created By</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 pr-3 font-mono">{b.id}</td>
                    <td className="py-2 pr-3">{b.accountsCount}</td>
                    <td className="py-2 pr-3">{b.createdBy}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={b.status === 'reverted' ? 'warning' : 'success'}>{b.status}</Badge>
                    </td>
                    <td className="py-2 text-right">
                      {b.status !== 'reverted' && (
                        <Button size="sm" variant="outline" onClick={() => handleUndo(b.id)}>
                          <Undo2 className="h-3.5 w-3.5" /> Undo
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

export function PortfolioListPage() {
  const navigate = useNavigate();
  const addToast = useUIStore((s) => s.addToast);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [drawerPortfolio, setDrawerPortfolio] = useState<PortfolioConfig | null>(null);
  const [drawerAccounts, setDrawerAccounts] = useState<Account[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      const res = await apiFetch<{ portfolios: PortfolioConfig[]; total: number }>(
        `/portfolio-settings/portfolios?${qs.toString()}`,
      );
      setPortfolios(res.portfolios);
      setTotal(res.total);
    } catch (err) {
      addToast({ title: 'Failed to load portfolios', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, addToast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDrawer = async (p: PortfolioConfig) => {
    setDrawerPortfolio(p);
    const res = await apiFetch<{ accounts: Account[] }>(`/portfolio-settings/portfolios/${p.id}/export`);
    setDrawerAccounts(res.accounts);
  };

  const handleExport = async (p: PortfolioConfig) => {
    try {
      const res = await apiFetch<{ accounts: Account[] }>(`/portfolio-settings/portfolios/${p.id}/export`);
      const ws = XLSX.utils.json_to_sheet(res.accounts);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Accounts');
      XLSX.writeFile(wb, `${p.code || p.name}-accounts.xlsx`);
      addToast({ title: `Exported ${res.accounts.length} account(s)`, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Export failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleDuplicate = async (p: PortfolioConfig) => {
    await apiFetch(`/portfolio-settings/portfolios/${p.id}/duplicate`, { method: 'POST' });
    addToast({ title: 'Portfolio duplicated', variant: 'success' });
    await load();
  };

  const handleArchive = async (p: PortfolioConfig) => {
    await apiFetch(`/portfolio-settings/portfolios/${p.id}/archive`, { method: 'POST' });
    addToast({ title: 'Portfolio archived', variant: 'success' });
    await load();
  };

  const handleDelete = async (p: PortfolioConfig) => {
    if (!window.confirm(`Delete portfolio "${p.name}" and its uploaded accounts?`)) return;
    await apiFetch(`/portfolio-settings/portfolios/${p.id}?deleteAccounts=1`, { method: 'DELETE' });
    addToast({ title: 'Portfolio deleted', variant: 'success' });
    await load();
  };

  const bucketChart = useMemo(() => {
    const map = new Map<string, number>();
    drawerAccounts.forEach((a) => map.set(a.bucket, (map.get(a.bucket) || 0) + 1));
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [drawerAccounts]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Portfolio List"
        description="View, filter, export, duplicate, and manage all portfolios."
        breadcrumbs={['Portfolio Settings', 'Portfolio List']}
        actions={
          <Button size="sm" onClick={() => navigate('/portfolio-settings/create')}>
            <Plus className="h-3.5 w-3.5" /> Create Portfolio
          </Button>
        }
      />

      <Card className="p-4 text-xs">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, code, client..."
              className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface pl-9 pr-3"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Paused">Paused</option>
            <option value="Archived">Archived</option>
          </select>
        </div>

        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : portfolios.length === 0 ? (
          <EmptyState title="No portfolios found" description="Create your first portfolio to get started." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Client</th>
                  <th className="py-2 pr-3 font-medium">Total</th>
                  <th className="py-2 pr-3 font-medium">Allocated</th>
                  <th className="py-2 pr-3 font-medium">Unallocated</th>
                  <th className="py-2 pr-3 font-medium">Outstanding</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Created</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {portfolios.map((p) => (
                  <tr key={p.id} className="hover:bg-bg-subtle/40">
                    <td className="py-2.5 pr-3 font-semibold text-text">{p.name}</td>
                    <td className="py-2.5 pr-3 text-text-muted">{p.clientName || '-'}</td>
                    <td className="py-2.5 pr-3 font-mono">{p.accountCount ?? 0}</td>
                    <td className="py-2.5 pr-3 font-mono text-success-fg">{p.allocatedCount ?? 0}</td>
                    <td className="py-2.5 pr-3 font-mono text-warning-fg">{p.unallocatedCount ?? 0}</td>
                    <td className="py-2.5 pr-3 font-mono">{formatCurrency(p.totalOverdue ?? 0)}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={p.status === 'Active' ? 'success' : p.status === 'Archived' ? 'neutral' : 'warning'}>
                        {p.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-text-muted">{p.createdAt}</td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" title="View" onClick={() => openDrawer(p)}>
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Export Excel" onClick={() => handleExport(p)}>
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Duplicate" onClick={() => handleDuplicate(p)}>
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        {p.status !== 'Archived' && (
                          <Button size="sm" variant="ghost" title="Archive" onClick={() => handleArchive(p)}>
                            <Archive className="h-3.5 w-3.5 text-warning-fg" />
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" title="Delete" onClick={() => void handleDelete(p)}>
                          <Trash2 className="h-3.5 w-3.5 text-danger-fg" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {total > 20 && (
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
            <Button size="sm" variant="outline" disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </Card>

      {drawerPortfolio && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="h-full w-full max-w-2xl overflow-y-auto bg-bg-surface p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-base font-semibold text-text">{drawerPortfolio.name}</h2>
                <p className="text-xs text-text-muted">{drawerAccounts.length} accounts</p>
              </div>
              <button type="button" onClick={() => setDrawerPortfolio(null)}>
                <X className="h-5 w-5 text-text-muted" />
              </button>
            </div>
            {bucketChart.length > 0 && (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bucketChart}>
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#F97316" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-2">Account</th>
                    <th className="py-1.5 pr-2">Customer</th>
                    <th className="py-1.5 pr-2">Agent</th>
                    <th className="py-1.5 pr-2">DPD</th>
                    <th className="py-1.5">Overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {drawerAccounts.slice(0, 50).map((a) => (
                    <tr key={a.id}>
                      <td className="py-1.5 pr-2 font-mono">{a.accountNumber}</td>
                      <td className="py-1.5 pr-2">{a.customerName}</td>
                      <td className="py-1.5 pr-2">{a.agentName}</td>
                      <td className="py-1.5 pr-2">{a.dpd}</td>
                      <td className="py-1.5 font-mono">{formatCurrency(a.overdueAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function RevertPolicyPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [policies, setPolicies] = useState<RevertPolicy[]>([]);
  const [runs, setRuns] = useState<RevertPolicyRun[]>([]);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [form, setForm] = useState({
    name: '',
    portfolioId: '',
    conditionType: 'no_contact_days' as RevertPolicy['conditionType'],
    threshold: 7,
    action: 'return_to_pool' as RevertPolicy['action'],
    targetPortfolioId: '',
    runTime: '23:00',
  });

  const load = useCallback(async () => {
    const [rpRes, pfRes] = await Promise.all([
      apiFetch<{ policies: RevertPolicy[]; runs: RevertPolicyRun[] }>('/portfolio-settings/revert-policies'),
      apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200'),
    ]);
    setPolicies(rpRes.policies);
    setRuns(rpRes.runs);
    setPortfolios(pfRes.portfolios);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/portfolio-settings/revert-policies', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          portfolioId: form.portfolioId || null,
          targetPortfolioId: form.targetPortfolioId || null,
        }),
      });
      setForm((f) => ({ ...f, name: '' }));
      addToast({ title: 'Revert policy created', variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: 'Create failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleDryRun = async (id: string) => {
    const res = await apiFetch<{ count: number }>(`/portfolio-settings/revert-policies/${id}/dry-run`, { method: 'POST' });
    addToast({ title: `Dry Run: ${res.count} account(s) would be affected`, variant: 'default' });
  };

  const handleRunNow = async (id: string) => {
    const res = await apiFetch<{ affectedCount: number }>(`/portfolio-settings/revert-policies/${id}/run`, { method: 'POST' });
    addToast({ title: `Policy executed: ${res.affectedCount} account(s) reverted`, variant: 'success' });
    await load();
  };

  const handleDownloadRun = async (runId: string) => {
    const res = await apiFetch<{ accounts: Account[] }>(`/portfolio-settings/revert-policy-runs/${runId}/accounts`);
    const ws = XLSX.utils.json_to_sheet(res.accounts);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Affected');
    XLSX.writeFile(wb, `revert-run-${runId}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Revert Policy"
        description="Automate daily account reversion based on no-contact, no-PTP, or call attempt thresholds."
        breadcrumbs={['Portfolio Settings', 'Revert Policy']}
      />

      <Card className="p-4 text-xs">
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6 items-end">
          <div>
            <label className="mb-1 block font-medium text-text-muted">Policy Name *</label>
            <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="7-Day No Contact" className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Portfolio</label>
            <select value={form.portfolioId} onChange={(e) => setForm((f) => ({ ...f, portfolioId: e.target.value }))} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5">
              <option value="">Global (All)</option>
              {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Condition</label>
            <select value={form.conditionType} onChange={(e) => setForm((f) => ({ ...f, conditionType: e.target.value as RevertPolicy['conditionType'] }))} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5">
              <option value="no_contact_days">No Contact (Days)</option>
              <option value="no_ptp_days">No PTP (Days)</option>
              <option value="no_call_attempts">Max Call Attempts</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Threshold</label>
            <input type="number" min={1} value={form.threshold} onChange={(e) => setForm((f) => ({ ...f, threshold: Number(e.target.value) }))} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Run Time (UTC)</label>
            <input type="time" value={form.runTime} onChange={(e) => setForm((f) => ({ ...f, runTime: e.target.value }))} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5" />
          </div>
          <Button type="submit" size="sm"><Plus className="h-3.5 w-3.5" /> Add Policy</Button>
        </form>
      </Card>

      <Card className="p-4 text-xs">
        <h3 className="mb-3 font-semibold text-text">Configured Policies</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Condition</th>
                <th className="py-2 pr-3">Run Time</th>
                <th className="py-2 pr-3">Last Run</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {policies.map((pol) => (
                <tr key={pol.id}>
                  <td className="py-2 pr-3 font-semibold">{pol.name}</td>
                  <td className="py-2 pr-3">{pol.conditionType} &ge; {pol.threshold}</td>
                  <td className="py-2 pr-3 font-mono">{pol.runTime}</td>
                  <td className="py-2 pr-3 text-text-muted">{pol.lastRunAt ? new Date(pol.lastRunAt).toLocaleString() : 'Never'}</td>
                  <td className="py-2 text-right space-x-1">
                    <Button size="sm" variant="outline" onClick={() => handleDryRun(pol.id)}>Dry Run</Button>
                    <Button size="sm" onClick={() => handleRunNow(pol.id)}><Play className="h-3 w-3" /> Run Now</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { await apiFetch(`/portfolio-settings/revert-policies/${pol.id}`, { method: 'DELETE' }); await load(); }}>
                      <Trash2 className="h-3.5 w-3.5 text-danger" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {runs.length > 0 && (
        <Card className="p-4 text-xs">
          <h3 className="mb-3 font-semibold text-text">Run Log</h3>
          <div className="space-y-2">
            {runs.slice(0, 15).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between border-b border-border py-1.5">
                <span><strong>{r.policyName}</strong> ({r.affectedCount} accounts)</span>
                <div className="flex items-center gap-2">
                  <span className="text-text-muted">{new Date(r.runAt).toLocaleString()}</span>
                  <Button size="sm" variant="outline" onClick={() => handleDownloadRun(r.id)}>
                    <Download className="h-3 w-3" /> Affected
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

export function ArchivePortfolioPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [search, setSearch] = useState('');
  const [archiveTarget, setArchiveTarget] = useState<PortfolioConfig | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200');
    setPortfolios(res.portfolios);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return portfolios.filter((p) => {
      const isArch = p.status === 'Archived';
      if (tab === 'active' && isArch) return false;
      if (tab === 'archived' && !isArch) return false;
      if (q && !`${p.name} ${p.code} ${p.clientName || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [portfolios, tab, search]);

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    await apiFetch(`/portfolio-settings/portfolios/${archiveTarget.id}/archive`, { method: 'POST' });
    addToast({ title: 'Portfolio archived', variant: 'success' });
    setArchiveTarget(null);
    await load();
  };

  const handleRestore = async (id: string) => {
    await apiFetch(`/portfolio-settings/portfolios/${id}/restore`, { method: 'POST' });
    addToast({ title: 'Portfolio restored', variant: 'success' });
    await load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Archive Portfolio"
        description="Archive completed portfolios to exclude them from dialer & dashboard, or restore anytime."
        breadcrumbs={['Portfolio Settings', 'Archive Portfolio']}
      />

      <div className="flex gap-2">
        <Button size="sm" variant={tab === 'active' ? 'primary' : 'outline'} onClick={() => setTab('active')}>Active Portfolios</Button>
        <Button size="sm" variant={tab === 'archived' ? 'primary' : 'outline'} onClick={() => setTab('archived')}>Archived</Button>
      </div>

      <Card className="p-4 text-xs space-y-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search portfolios..."
          className="min-h-[36px] w-full max-w-xs rounded-control border border-border bg-bg-surface px-3"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Accounts</th>
                <th className="py-2 pr-3">Overdue</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 pr-3 font-semibold">{p.name}</td>
                  <td className="py-2.5 pr-3">{p.accountCount ?? 0}</td>
                  <td className="py-2.5 pr-3 font-mono">{formatCurrency(p.totalOverdue ?? 0)}</td>
                  <td className="py-2.5 pr-3"><Badge variant={p.status === 'Archived' ? 'neutral' : 'success'}>{p.status}</Badge></td>
                  <td className="py-2.5 text-right">
                    {tab === 'active' ? (
                      <Button size="sm" variant="outline" onClick={() => setArchiveTarget(p)}>
                        <Archive className="h-3.5 w-3.5" /> Archive
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => handleRestore(p.id)}>
                        <RotateCcw className="h-3.5 w-3.5" /> Restore
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={confirmArchive}
        title={`Archive ${archiveTarget?.name}?`}
        description={`This portfolio has ${archiveTarget?.accountCount ?? 0} accounts. Archiving excludes it from dashboard, dialer, and allocations while preserving all data.`}
        confirmLabel="Archive Portfolio"
      />
    </div>
  );
}
