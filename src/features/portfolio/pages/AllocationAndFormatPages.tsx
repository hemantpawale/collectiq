import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Copy,
  Download,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { formatCurrency } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import {
  AllocationBatch,
  CampaignFormat,
  DataVisibilityRule,
  ManualFormat,
  ManualFormatColumn,
  PortfolioConfig,
  VisibilityMode,
} from '@/types';

interface AgentOption {
  id: string;
  name: string;
  team: string;
  role: string;
}

export function RandomAllocationPage() {
  const addToast = useUIStore((s) => s.addToast);
  const today = new Date().toISOString().slice(0, 10);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [portfolioId, setPortfolioId] = useState('');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [mode, setMode] = useState<'equal' | 'weighted' | 'fixed'>('equal');
  const [fixedCount, setFixedCount] = useState(10);
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [bucket, setBucket] = useState('');
  const [state, setState] = useState('');
  const [dpdMin, setDpdMin] = useState('');
  const [dpdMax, setDpdMax] = useState('');
  const [amountMin, setAmountMin] = useState('');
  const [amountMax, setAmountMax] = useState('');
  const [validFrom, setValidFrom] = useState(today);
  const [validTo, setValidTo] = useState('');
  const [preview, setPreview] = useState<{ poolCount: number; preview: { agentId: string; agentName: string; count: number; totalAmount: number }[] } | null>(null);

  useEffect(() => {
    apiFetch<{ portfolios: PortfolioConfig[]; agents: AgentOption[] }>('/portfolio-settings/portfolios?pageSize=200')
      .then((res) => {
        setPortfolios(res.portfolios.filter((p) => p.status !== 'Archived'));
        setAgents(res.agents);
        if (res.portfolios[0]) setPortfolioId(res.portfolios[0].id);
      })
      .catch(() => {});
  }, []);

  const toggleAgent = (id: string) => {
    setSelectedAgents((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const payload = () => ({
    portfolioId,
    agentIds: selectedAgents,
    mode,
    fixedCount,
    weights,
    bucket,
    state,
    dpdMin,
    dpdMax,
    amountMin,
    amountMax,
    validFrom,
    validTo,
  });

  const handlePreview = async () => {
    try {
      const res = await apiFetch<NonNullable<typeof preview>>('/portfolio-settings/random-allocation/preview', {
        method: 'POST',
        body: JSON.stringify(payload()),
      });
      setPreview(res);
    } catch (err) {
      addToast({ title: 'Preview failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleConfirm = async () => {
    try {
      const res = await apiFetch<{ totalAssigned: number }>('/portfolio-settings/random-allocation', {
        method: 'POST',
        body: JSON.stringify(payload()),
      });
      addToast({ title: `Allocated ${res.totalAssigned} account(s)`, variant: 'success' });
      setPreview(null);
    } catch (err) {
      addToast({ title: 'Allocation failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Random Allocation"
        description="Distribute unallocated accounts across selected agents with equal, weighted, or fixed split."
        breadcrumbs={['Portfolio Settings', 'Random Allocation']}
      />

      <Card className="space-y-4 p-5 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block font-medium text-text-muted">Portfolio</label>
            <select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3">
              <option value="">All Active Portfolios</option>
              {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Allocation Mode</label>
            <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3">
              <option value="equal">Equal Split</option>
              <option value="weighted">Weighted by Capacity</option>
              <option value="fixed">Fixed Count per Agent</option>
            </select>
          </div>
          {mode === 'fixed' && (
            <div>
              <label className="mb-1 block font-medium text-text-muted">Count per Agent</label>
              <input type="number" min={1} value={fixedCount} onChange={(e) => setFixedCount(Number(e.target.value))} className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3" />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          <input placeholder="Bucket" value={bucket} onChange={(e) => setBucket(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input placeholder="State" value={state} onChange={(e) => setState(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="DPD Min" value={dpdMin} onChange={(e) => setDpdMin(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="DPD Max" value={dpdMax} onChange={(e) => setDpdMax(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="Amt Min" value={amountMin} onChange={(e) => setAmountMin(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
          <input type="number" placeholder="Amt Max" value={amountMax} onChange={(e) => setAmountMax(e.target.value)} className="min-h-[36px] rounded-control border border-border bg-bg-surface px-2.5" />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-text-muted">Valid From</label>
            <input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-text-muted">Valid To (Auto-Revert Date)</label>
            <input type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} className="min-h-[36px] w-full rounded-control border border-border bg-bg-surface px-2.5" />
          </div>
        </div>

        <div>
          <p className="mb-2 font-medium text-text-muted">Select Agents ({selectedAgents.length} selected)</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {agents.map((ag) => (
              <div key={ag.id} className="flex items-center justify-between rounded-control border border-border p-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={selectedAgents.includes(ag.id)} onChange={() => toggleAgent(ag.id)} />
                  <span className="font-medium text-text">{ag.name}</span>
                  <span className="text-[11px] text-text-muted">({ag.role})</span>
                </label>
                {mode === 'weighted' && selectedAgents.includes(ag.id) && (
                  <input
                    type="number"
                    min={1}
                    value={weights[ag.id] ?? 1}
                    onChange={(e) => setWeights((w) => ({ ...w, [ag.id]: Number(e.target.value) }))}
                    className="w-14 rounded border border-border px-1.5 py-0.5 text-center"
                    title="Weight"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap justify-between gap-2">
          <Button size="sm" variant="outline" onClick={handlePreview} disabled={selectedAgents.length === 0}>Preview Split</Button>
          <Button size="sm" onClick={handleConfirm} disabled={selectedAgents.length === 0}>Confirm Allocation</Button>
        </div>

        {preview && (
          <div className="rounded-control border border-border bg-bg-subtle/40 p-3">
            <p className="mb-2 font-semibold">Available Pool: {preview.poolCount} unallocated accounts</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-3">Agent</th>
                    <th className="py-1.5 pr-3">Count</th>
                    <th className="py-1.5">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.preview.map((row) => (
                    <tr key={row.agentId}>
                      <td className="py-1.5 pr-3 font-medium">{row.agentName}</td>
                      <td className="py-1.5 pr-3 font-mono">{row.count}</td>
                      <td className="py-1.5 font-mono">{formatCurrency(row.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

export function ShuffleRevertPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [tab, setTab] = useState<'shuffle' | 'revert'>('shuffle');
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [batches, setBatches] = useState<AllocationBatch[]>([]);
  const [portfolioId, setPortfolioId] = useState('');
  const [agentId, setAgentId] = useState('');
  const [bucket, setBucket] = useState('');
  const [previewCount, setPreviewCount] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [pfRes, bRes] = await Promise.all([
      apiFetch<{ portfolios: PortfolioConfig[]; agents: AgentOption[] }>('/portfolio-settings/portfolios?pageSize=200'),
      apiFetch<{ batches: AllocationBatch[] }>('/portfolio-settings/batches'),
    ]);
    setPortfolios(pfRes.portfolios);
    setAgents(pfRes.agents);
    setBatches(bRes.batches);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const handlePreview = async () => {
    const endpoint = tab === 'shuffle' ? '/portfolio-settings/shuffle/preview' : '/portfolio-settings/revert/preview';
    const res = await apiFetch<{ count: number }>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ portfolioId, agentId, bucket }),
    });
    setPreviewCount(res.count);
  };

  const handleConfirm = async () => {
    try {
      const endpoint = tab === 'shuffle' ? '/portfolio-settings/shuffle' : '/portfolio-settings/revert';
      const res = await apiFetch<{ count: number }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ portfolioId, agentId, bucket }),
      });
      addToast({ title: `${tab === 'shuffle' ? 'Shuffled' : 'Reverted'} ${res.count} account(s)`, variant: 'success' });
      setPreviewCount(null);
      await load();
    } catch (err) {
      addToast({ title: 'Action failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleUndo = async (batchId: string) => {
    try {
      const res = await apiFetch<{ restoredCount: number }>(`/portfolio-settings/batches/${batchId}/undo`, { method: 'POST' });
      addToast({ title: `Batch undone (${res.restoredCount} accounts restored)`, variant: 'success' });
      await load();
    } catch (err) {
      addToast({ title: 'Undo failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Shuffle or Revert"
        description="Re-randomize allocated accounts or revert them to the unallocated pool."
        breadcrumbs={['Portfolio Settings', 'Shuffle or Revert']}
      />

      <div className="flex gap-2">
        <Button size="sm" variant={tab === 'shuffle' ? 'primary' : 'outline'} onClick={() => { setTab('shuffle'); setPreviewCount(null); }}>
          <Shuffle className="h-3.5 w-3.5" /> Shuffle
        </Button>
        <Button size="sm" variant={tab === 'revert' ? 'primary' : 'outline'} onClick={() => { setTab('revert'); setPreviewCount(null); }}>
          <RotateCcw className="h-3.5 w-3.5" /> Revert
        </Button>
      </div>

      <Card className="space-y-4 p-5 text-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3">
            <option value="">All Portfolios</option>
            {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {tab === 'revert' && (
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3">
              <option value="">All Agents</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <input placeholder="Filter Bucket (optional)" value={bucket} onChange={(e) => setBucket(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={handlePreview}>Preview Count</Button>
            {previewCount !== null && <Badge variant="primary">{previewCount} allocated accounts</Badge>}
          </div>
          <Button size="sm" onClick={handleConfirm}>
            Confirm {tab === 'shuffle' ? 'Shuffle' : 'Revert'}
          </Button>
        </div>
      </Card>

      <Card className="p-4 text-xs">
        <h3 className="mb-3 font-semibold text-text">Batch History</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3">Batch ID</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Accounts</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3 font-mono">{b.id}</td>
                  <td className="py-2 pr-3 capitalize">{b.type}</td>
                  <td className="py-2 pr-3">{b.accountsCount}</td>
                  <td className="py-2 pr-3"><Badge variant={b.status === 'reverted' ? 'warning' : 'success'}>{b.status}</Badge></td>
                  <td className="py-2 text-right">
                    {b.status !== 'reverted' && (
                      <Button size="sm" variant="outline" onClick={() => handleUndo(b.id)}>Undo this batch</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

const VISIBILITY_FIELDS = [
  { key: 'mobile', label: 'Mobile' },
  { key: 'alt_mobile', label: 'Alt Mobile' },
  { key: 'email', label: 'Email' },
  { key: 'address', label: 'Address' },
  { key: 'outstanding_amount', label: 'Outstanding Amount' },
  { key: 'due_amount', label: 'Due Amount' },
];
const VISIBILITY_ROLES = ['Admin', 'Manager', 'TL', 'Agent'];

export function DataVisibilityPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [portfolioId, setPortfolioId] = useState('');
  const [matrix, setMatrix] = useState<Record<string, VisibilityMode>>({});

  useEffect(() => {
    apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200')
      .then((res) => setPortfolios(res.portfolios))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const qs = portfolioId ? `?portfolioId=${portfolioId}` : '';
    apiFetch<{ rules: DataVisibilityRule[] }>(`/portfolio-settings/data-visibility${qs}`)
      .then((res) => {
        const next: Record<string, VisibilityMode> = {};
        res.rules.forEach((r) => {
          next[`${r.roleOrUser}:${r.fieldName}`] = r.visibility;
        });
        setMatrix(next);
      })
      .catch(() => {});
  }, [portfolioId]);

  const setCell = (role: string, field: string, mode: VisibilityMode) => {
    setMatrix((m) => ({ ...m, [`${role}:${field}`]: mode }));
  };

  const handleSave = async () => {
    const rules: { roleOrUser: string; fieldName: string; visibility: VisibilityMode }[] = [];
    for (const role of VISIBILITY_ROLES) {
      for (const f of VISIBILITY_FIELDS) {
        rules.push({
          roleOrUser: role,
          fieldName: f.key,
          visibility: matrix[`${role}:${f.key}`] || 'show',
        });
      }
    }
    await apiFetch('/portfolio-settings/data-visibility', {
      method: 'PUT',
      body: JSON.stringify({ portfolioId: portfolioId || null, rules }),
    });
    addToast({ title: 'Data visibility rules saved & enforced on server', variant: 'success' });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Data Visibility"
        description="Control Show / Mask / Hide per field and role, enforced server-side in all APIs & exports."
        breadcrumbs={['Portfolio Settings', 'Data Visibility']}
      />

      <Card className="space-y-4 p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3">
            <option value="">Global Default Rules</option>
            {portfolios.map((p) => <option key={p.id} value={p.id}>Override: {p.name}</option>)}
          </select>
          <Button size="sm" onClick={handleSave}><Save className="h-3.5 w-3.5" /> Save Rules</Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3">Field</th>
                {VISIBILITY_ROLES.map((r) => <th key={r} className="py-2 pr-3">{r}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {VISIBILITY_FIELDS.map((f) => (
                <tr key={f.key}>
                  <td className="py-2.5 pr-3 font-medium">{f.label}</td>
                  {VISIBILITY_ROLES.map((r) => {
                    const val = matrix[`${r}:${f.key}`] || 'show';
                    return (
                      <td key={r} className="py-2.5 pr-3">
                        <select
                          aria-label={`${r} ${f.label}`}
                          value={val}
                          onChange={(e) => setCell(r, f.key, e.target.value as VisibilityMode)}
                          className="min-h-[32px] rounded-control border border-border bg-bg-surface px-2"
                        >
                          <option value="show">Show</option>
                          <option value="mask">Mask</option>
                          <option value="hide">Hide</option>
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

const VARIABLES = ['{{customer_name}}', '{{due_amount}}', '{{due_date}}', '{{agent_name}}'];

export function CampaignFormatPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [formats, setFormats] = useState<CampaignFormat[]>([]);
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<CampaignFormat['channel']>('SMS');
  const [templateBody, setTemplateBody] = useState('Dear {{customer_name}}, your overdue amount of {{due_amount}} is due on {{due_date}}. Call {{agent_name}}.');

  const load = useCallback(async () => {
    const res = await apiFetch<{ formats: CampaignFormat[] }>('/portfolio-settings/campaign-formats');
    setFormats(res.formats);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const previewText = useMemo(() => {
    return templateBody
      .replace(/\{\{customer_name\}\}/g, 'Aarav Sharma')
      .replace(/\{\{due_amount\}\}/g, '₹18,500')
      .replace(/\{\{due_date\}\}/g, '2026-12-10')
      .replace(/\{\{agent_name\}\}/g, 'Priya Nair');
  }, [templateBody]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/portfolio-settings/campaign-formats', {
      method: 'POST',
      body: JSON.stringify({ name, channel, templateBody, variablesJson: VARIABLES }),
    });
    setName('');
    addToast({ title: 'Campaign template saved', variant: 'success' });
    await load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Campaign Format"
        description="Create SMS, WhatsApp, Email, and Voice templates with live variable preview."
        breadcrumbs={['Portfolio Settings', 'Campaign Format']}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5 text-xs">
          <form onSubmit={handleSave} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input required placeholder="Template Name" value={name} onChange={(e) => setName(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3" />
              <select value={channel} onChange={(e) => setChannel(e.target.value as CampaignFormat['channel'])} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3">
                <option value="SMS">SMS</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Email">Email</option>
                <option value="Voice">Voice</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTemplateBody((b) => `${b} ${v}`)}
                  className="rounded-full border border-border bg-bg-subtle px-2.5 py-0.5 font-mono text-[11px] hover:border-primary"
                >
                  + {v}
                </button>
              ))}
            </div>
            <textarea rows={4} value={templateBody} onChange={(e) => setTemplateBody(e.target.value)} className="w-full rounded-control border border-border bg-bg-surface p-2.5" />
            <div className="flex items-center justify-between text-text-muted">
              <span>{channel === 'SMS' ? `${templateBody.length} chars (${Math.ceil(templateBody.length / 160)} SMS)` : `${templateBody.length} chars`}</span>
              <Button type="submit" size="sm"><Plus className="h-3.5 w-3.5" /> Save Template</Button>
            </div>
          </form>
        </Card>

        <Card className="p-5 text-xs space-y-2">
          <h3 className="font-semibold text-text">Live Sample Preview</h3>
          <div className="rounded-control border border-border bg-bg-subtle/50 p-3 text-sm text-text">
            {previewText}
          </div>
        </Card>
      </div>

      <Card className="p-4 text-xs">
        <h3 className="mb-3 font-semibold text-text">Saved Templates</h3>
        <div className="space-y-2">
          {formats.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2">
              <div>
                <span className="font-semibold">{f.name}</span>{' '}
                <Badge variant="primary">{f.channel}</Badge>
                <p className="text-text-muted mt-0.5">{f.templateBody}</p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await apiFetch('/portfolio-settings/campaign-formats', {
                      method: 'POST',
                      body: JSON.stringify({ name: `${f.name} (Copy)`, channel: f.channel, templateBody: f.templateBody }),
                    });
                    await load();
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await apiFetch(`/portfolio-settings/campaign-formats/${f.id}`, { method: 'DELETE' });
                    await load();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function ManualFormatPage() {
  const addToast = useUIStore((s) => s.addToast);
  const [formats, setFormats] = useState<ManualFormat[]>([]);
  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [name, setName] = useState('Standard Loan Sheet');
  const [portfolioId, setPortfolioId] = useState('');
  const [columns, setColumns] = useState<ManualFormatColumn[]>([
    { name: 'account_no', required: true, type: 'text', order: 1, sample: 'AC-10001' },
    { name: 'customer_name', required: true, type: 'text', order: 2, sample: 'Aarav Sharma' },
    { name: 'mobile', required: true, type: 'phone', order: 3, sample: '9876543210' },
    { name: 'dpd', required: true, type: 'number', order: 4, sample: '45' },
    { name: 'due_amount', required: true, type: 'number', order: 5, sample: '18500' },
  ]);

  const load = useCallback(async () => {
    const [mfRes, pfRes] = await Promise.all([
      apiFetch<{ formats: ManualFormat[] }>('/portfolio-settings/manual-formats'),
      apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolio-settings/portfolios?pageSize=200'),
    ]);
    setFormats(mfRes.formats);
    setPortfolios(pfRes.portfolios);
  }, []);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const downloadSample = (cols: ManualFormatColumn[], fmtName: string) => {
    const sorted = [...cols].sort((a, b) => a.order - b.order);
    const row: Record<string, string> = {};
    sorted.forEach((c) => {
      row[c.name] = c.sample;
    });
    const ws = XLSX.utils.json_to_sheet([row]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    XLSX.writeFile(wb, `${fmtName.replace(/\s+/g, '-').toLowerCase()}-sample.xlsx`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/portfolio-settings/manual-formats', {
      method: 'POST',
      body: JSON.stringify({ name, portfolioId: portfolioId || null, columnsJson: columns }),
    });
    addToast({ title: 'Manual format saved', variant: 'success' });
    await load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Manual Format"
        description="Define custom upload sheet column layouts and download sample Excel templates."
        breadcrumbs={['Portfolio Settings', 'Manual Format']}
      />

      <Card className="p-5 text-xs space-y-4">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Format Name" className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3" />
            <select value={portfolioId} onChange={(e) => setPortfolioId(e.target.value)} className="min-h-[38px] rounded-control border border-border bg-bg-surface px-3">
              <option value="">Global (Unassigned)</option>
              {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            {columns.map((c, idx) => (
              <div key={idx} className="grid grid-cols-2 gap-2 sm:grid-cols-6 items-center">
                <input value={c.name} onChange={(e) => setColumns((cols) => cols.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} placeholder="Column name" className="min-h-[34px] rounded border border-border bg-bg-surface px-2" />
                <select value={c.type} onChange={(e) => setColumns((cols) => cols.map((x, i) => (i === idx ? { ...x, type: e.target.value as ManualFormatColumn['type'] } : x)))} className="min-h-[34px] rounded border border-border bg-bg-surface px-2">
                  <option value="text">text</option>
                  <option value="number">number</option>
                  <option value="date">date</option>
                  <option value="phone">phone</option>
                  <option value="email">email</option>
                </select>
                <input value={c.sample} onChange={(e) => setColumns((cols) => cols.map((x, i) => (i === idx ? { ...x, sample: e.target.value } : x)))} placeholder="Sample" className="min-h-[34px] rounded border border-border bg-bg-surface px-2" />
                <input type="number" value={c.order} onChange={(e) => setColumns((cols) => cols.map((x, i) => (i === idx ? { ...x, order: Number(e.target.value) } : x)))} className="min-h-[34px] rounded border border-border bg-bg-surface px-2" />
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={c.required} onChange={(e) => setColumns((cols) => cols.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)))} />
                  Required
                </label>
                <Button type="button" size="sm" variant="ghost" onClick={() => setColumns((cols) => cols.filter((_, i) => i !== idx))}>
                  <Trash2 className="h-3.5 w-3.5 text-danger" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setColumns((c) => [...c, { name: '', required: false, type: 'text', order: c.length + 1, sample: '' }])}>
                <Plus className="h-3.5 w-3.5" /> Add Column
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => downloadSample(columns, name)}>
                <Download className="h-3.5 w-3.5" /> Download Sample Excel
              </Button>
            </div>
            <Button type="submit" size="sm"><Save className="h-3.5 w-3.5" /> Save Format</Button>
          </div>
        </form>
      </Card>

      {formats.length > 0 && (
        <Card className="p-4 text-xs">
          <h3 className="mb-2 font-semibold text-text">Saved Manual Formats</h3>
          <div className="space-y-2">
            {formats.map((mf) => (
              <div key={mf.id} className="flex items-center justify-between border-b border-border py-2">
                <span><strong>{mf.name}</strong> ({mf.columnsJson.length} columns)</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => downloadSample(mf.columnsJson, mf.name)}>
                    <Download className="h-3.5 w-3.5" /> Sample
                  </Button>
                  <Button size="sm" variant="ghost" onClick={async () => { await apiFetch(`/portfolio-settings/manual-formats/${mf.id}`, { method: 'DELETE' }); await load(); }}>
                    <Trash2 className="h-3.5 w-3.5 text-danger" />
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
