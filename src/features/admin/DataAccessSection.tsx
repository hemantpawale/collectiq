import { useCallback, useEffect, useState } from 'react';
import { Check, Database, Download, KeyRound, RotateCcw, Send, ShieldCheck, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch, API_BASE } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';

interface DataRequestRow {
  id: string;
  requestType?: 'OLD_DATA' | 'EXPIRY_EXTENSION';
  requestedExpiryDate?: string | null;
  requesterName?: string;
  requesterRole: string;
  agencyId: string | null;
  agencyName?: string;
  portfolioName?: string;
  dateFrom: string;
  dateTo: string;
  reason: string;
  status: string;
  decisionNote?: string | null;
  createdAt: string;
}

interface DataGrantRow {
  id: string;
  requestId: string | null;
  grantedToAgencyId: string | null;
  grantedToUserId: string | null;
  portfolioId: string | null;
  dateFrom: string;
  dateTo: string;
  accessMode: 'VIEW_ONLY' | 'VIEW_EXPORT';
  expiresAt: string;
  revokedAt?: string | null;
}

interface AuditLogRow {
  id: string;
  userName?: string;
  role?: string;
  action: string;
  entity: string;
  entityId: string;
  createdAt: string;
}

export function DataAccessSection({
  agencies,
  onSeeded,
}: {
  agencies: { id: string; agencyName: string }[];
  onSeeded?: () => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const token = useAuthStore((s) => s.token);
  const [tab, setTab] = useState<'requests' | 'grants' | 'retention' | 'recycle'>('requests');
  const [requests, setRequests] = useState<DataRequestRow[]>([]);
  const [grants, setGrants] = useState<DataGrantRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [recycleItems, setRecycleItems] = useState<
    Array<{ entity: string; id: string; label: string; deletedAt: string; reason: string }>
  >([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [perms, setPerms] = useState({
    maxMonthsAgency: 6,
    maxExpiryDays: 90,
    maskSensitiveForEmployee: true,
    maskSensitiveForAgency: false,
    employeeExportEnabled: false,
    adminEditDeleteEnabled: true,
  });

  // Direct Share form
  const [shareTargetAgency, setShareTargetAgency] = useState('');
  const [shareFrom, setShareFrom] = useState('');
  const [shareTo, setShareTo] = useState('');
  const [shareMode, setShareMode] = useState<'VIEW_ONLY' | 'VIEW_EXPORT'>('VIEW_ONLY');
  const [shareDays, setShareDays] = useState('15');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [reqRes, grRes, permRes, audRes, recRes] = await Promise.all([
        apiFetch<{ requests: DataRequestRow[] }>('/data-requests'),
        apiFetch<{ grants: DataGrantRow[] }>('/data-grants'),
        apiFetch<{ permissions: typeof perms }>('/allocation-permissions'),
        apiFetch<{ logs: AuditLogRow[] }>('/audit-logs?limit=50'),
        apiFetch<{ items: typeof recycleItems }>('/admin/recycle-bin'),
      ]);
      setRequests(reqRes.requests);
      setGrants(grRes.grants);
      setPerms(permRes.permissions);
      setLogs(audRes.logs);
      setRecycleItems(recRes.items || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load data access records';
      setLoadError(msg);
      addToast({ title: 'Failed to load Data Access', description: msg, variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const decideRequest = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    let decisionNote = '';
    if (decision === 'REJECTED') {
      const input = window.prompt('Enter rejection reason (required):');
      if (!input || !input.trim()) return;
      decisionNote = input.trim();
    }
    try {
      await apiFetch(`/data-requests/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          decisionNote,
          accessMode: 'VIEW_ONLY',
          expiryDays: 15,
        }),
      });
      addToast({ title: `Request ${decision.toLowerCase()}`, variant: 'success' });
      void loadAll();
    } catch (err) {
      addToast({ title: 'Decision failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const revokeGrant = async (id: string) => {
    await apiFetch(`/data-grants/${id}/revoke`, { method: 'PATCH' });
    addToast({ title: 'Grant revoked immediately', variant: 'success' });
    void loadAll();
  };

  const shareDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/data-grants', {
        method: 'POST',
        body: JSON.stringify({
          grantedToAgencyId: shareTargetAgency,
          dateFrom: shareFrom,
          dateTo: shareTo,
          accessMode: shareMode,
          expiryDays: Number(shareDays) || 15,
        }),
      });
      addToast({ title: 'Archived data shared directly', variant: 'success' });
      void loadAll();
    } catch (err) {
      addToast({ title: 'Share failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const savePermissions = async () => {
    await apiFetch('/allocation-permissions', {
      method: 'PUT',
      body: JSON.stringify(perms),
    });
    addToast({ title: 'Retention & permission matrix saved', variant: 'success' });
    void loadAll();
  };

  const seedDemo = async () => {
    const res = await apiFetch<{ addedAccounts: number }>('/allocations/seed-demo', { method: 'POST' });
    addToast({ title: `Seeded 2 agencies & ${res.addedAccounts} multi-month allocations`, variant: 'success' });
    onSeeded?.();
    void loadAll();
  };

  const exportFullBackup = async () => {
    const res = await fetch(`${API_BASE}/admin/export-backup`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solvance-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast({ title: 'Full database backup downloaded', variant: 'success' });
  };

  const restoreItem = async (entity: string, id: string) => {
    await apiFetch(`/admin/recycle-bin/${entity}/${id}/restore`, { method: 'POST' });
    addToast({ title: `${entity} restored from Recycle Bin`, variant: 'success' });
    onSeeded?.();
    void loadAll();
  };

  const visibleRequests = requests.filter((r) => statusFilter === 'ALL' || r.status === statusFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {(
            [
              ['requests', 'Data Requests', KeyRound],
              ['grants', 'Active Grants & Direct Share', Send],
              ['retention', 'Retention, Matrix & Audit Log', SlidersHorizontal],
              ['recycle', `Recycle Bin (${recycleItems.length})`, Trash2],
            ] as const
          ).map(([id, label, Icon]) => (
            <Button
              key={id}
              size="sm"
              variant={tab === id ? 'primary' : 'outline'}
              onClick={() => setTab(id)}
            >
              <Icon className="h-3.5 w-3.5" /> {label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void exportFullBackup()}>
            <Download className="h-3.5 w-3.5" /> Export Full Backup
          </Button>
          <Button size="sm" variant="outline" onClick={() => void seedDemo()}>
            <Database className="h-3.5 w-3.5" /> Seed 8-Month Demo Data
          </Button>
        </div>
      </div>

      {loadError && (
        <Card className="flex flex-wrap items-center justify-between gap-2 border-danger/30 bg-danger-soft p-3 text-xs text-danger-fg">
          <span>Server error: {loadError}. Existing records are safe — please retry.</span>
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>
            Retry
          </Button>
        </Card>
      )}

      {tab === 'requests' && (
        <Card className="p-4 text-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Older Data Access Requests</h3>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 rounded-lg border border-border bg-bg-surface px-2">
              <option value="ALL">All Statuses</option>
              {['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          {loading ? (
            <p className="py-6 text-center text-text-muted">Loading data requests...</p>
          ) : visibleRequests.length === 0 ? (
            <p className="py-6 text-center text-text-muted">No data requests found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2 pr-3">Requester / Agency</th>
                    <th className="py-2 pr-3">Portfolio</th>
                    <th className="py-2 pr-3">Date Range</th>
                    <th className="py-2 pr-3">Reason</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleRequests.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold">{r.requesterName || 'User'}</p>
                        <p className="text-[11px] text-text-muted">{r.agencyName}</p>
                      </td>
                      <td className="py-2.5 pr-3">{r.portfolioName || 'All'}</td>
                      <td className="py-2.5 pr-3 font-mono">
                        {r.requestType === 'EXPIRY_EXTENSION' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                            Extend → {r.requestedExpiryDate || r.dateTo}
                          </span>
                        ) : (
                          `${r.dateFrom} → ${r.dateTo}`
                        )}
                      </td>
                      <td className="py-2.5 pr-3 max-w-xs truncate" title={r.reason}>{r.reason}</td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={r.status === 'APPROVED' ? 'success' : r.status === 'PENDING' ? 'warning' : 'danger'}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {r.status === 'PENDING' && (
                          <div className="inline-flex gap-1">
                            <Button size="sm" variant="outline" onClick={() => void decideRequest(r.id, 'APPROVED')}>
                              <Check className="h-3.5 w-3.5 text-success" /> Approve
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => void decideRequest(r.id, 'REJECTED')}>
                              <X className="h-3.5 w-3.5 text-danger-fg" /> Reject
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'grants' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-4 text-xs">
            <h3 className="mb-3 text-sm font-semibold">Share Archived Data Directly</h3>
            <form onSubmit={shareDirect} className="space-y-3">
              <div>
                <label className="mb-1 block font-medium">Target Agency *</label>
                <select required value={shareTargetAgency} onChange={(e) => setShareTargetAgency(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-bg-surface px-2">
                  <option value="">Select Agency...</option>
                  {agencies.map((a) => <option key={a.id} value={a.id}>{a.agencyName}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" required value={shareFrom} onChange={(e) => setShareFrom(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2" />
                <input type="date" required value={shareTo} onChange={(e) => setShareTo(e.target.value)} className="h-9 rounded-lg border border-border bg-bg-surface px-2" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={shareMode} onChange={(e) => setShareMode(e.target.value as 'VIEW_ONLY' | 'VIEW_EXPORT')} className="h-9 rounded-lg border border-border bg-bg-surface px-2">
                  <option value="VIEW_ONLY">View Only</option>
                  <option value="VIEW_EXPORT">View + Export</option>
                </select>
                <input type="number" min="1" max="180" value={shareDays} onChange={(e) => setShareDays(e.target.value)} placeholder="Expiry days" className="h-9 rounded-lg border border-border bg-bg-surface px-2" />
              </div>
              <Button type="submit" className="w-full"><Send className="h-3.5 w-3.5" /> Grant Access</Button>
            </form>
          </Card>

          <Card className="p-4 text-xs lg:col-span-2">
            <h3 className="mb-3 text-sm font-semibold">Active &amp; Historical Grants ({grants.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2 pr-3">Agency / User</th>
                    <th className="py-2 pr-3">Range</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Expires</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {grants.map((g) => (
                    <tr key={g.id}>
                      <td className="py-2 pr-3 font-mono">{g.grantedToAgencyId || g.grantedToUserId}</td>
                      <td className="py-2 pr-3 font-mono">{g.dateFrom} → {g.dateTo}</td>
                      <td className="py-2 pr-3"><Badge variant="info">{g.accessMode}</Badge></td>
                      <td className="py-2 pr-3 font-mono">{g.expiresAt.slice(0, 10)}</td>
                      <td className="py-2 text-right">
                        {g.revokedAt ? (
                          <Badge variant="danger">Revoked</Badge>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => void revokeGrant(g.id)}>Revoke</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'retention' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-4 text-xs">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-primary" /> Retention &amp; Permission Matrix
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium">Max Rolling Months for Agency</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={perms.maxMonthsAgency}
                  onChange={(e) => setPerms((p) => ({ ...p, maxMonthsAgency: Number(e.target.value) || 6 }))}
                  className="h-9 w-32 rounded-lg border border-border bg-bg-surface px-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Max Portfolio Expiry Days (Agency)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={perms.maxExpiryDays}
                  onChange={(e) => setPerms((p) => ({ ...p, maxExpiryDays: Number(e.target.value) || 90 }))}
                  className="h-9 w-32 rounded-lg border border-border bg-bg-surface px-2"
                />
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={perms.employeeExportEnabled} onChange={(e) => setPerms((p) => ({ ...p, employeeExportEnabled: e.target.checked }))} />
              <span>Allow Employee Export</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={perms.adminEditDeleteEnabled} onChange={(e) => setPerms((p) => ({ ...p, adminEditDeleteEnabled: e.target.checked }))} />
              <span>Allow Admin Edit &amp; Soft Delete</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={perms.maskSensitiveForEmployee} onChange={(e) => setPerms((p) => ({ ...p, maskSensitiveForEmployee: e.target.checked }))} />
              <span>Mask Mobile Numbers for Employees</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={perms.maskSensitiveForAgency} onChange={(e) => setPerms((p) => ({ ...p, maskSensitiveForAgency: e.target.checked }))} />
              <span>Mask Mobile Numbers for Agencies</span>
            </label>
            <Button onClick={() => void savePermissions()}>Save Policy Settings</Button>
          </Card>

          <Card className="p-4 text-xs">
            <h3 className="mb-3 text-sm font-semibold">Audit Log ({logs.length})</h3>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {logs.map((l) => (
                <div key={l.id} className="rounded-lg border border-border/70 bg-bg-muted/30 p-2">
                  <div className="flex justify-between font-medium">
                    <span>{l.action}</span>
                    <span className="font-mono text-[10px] text-text-muted">{l.createdAt.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                  <p className="text-[11px] text-text-muted">
                    {l.userName} ({l.role}) • {l.entity}:{l.entityId}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === 'recycle' && (
        <Card className="p-4 text-xs">
          <h3 className="mb-3 text-sm font-semibold">Recycle Bin — Soft-Deleted Agencies &amp; Allocations ({recycleItems.length})</h3>
          {recycleItems.length === 0 ? (
            <p className="py-6 text-center text-text-muted">No soft-deleted records in Recycle Bin.</p>
          ) : (
            <div className="space-y-2">
              {recycleItems.map((item) => (
                <div key={`${item.entity}-${item.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                  <div>
                    <p className="font-semibold text-text">
                      <Badge variant="neutral" className="mr-2 uppercase">{item.entity}</Badge>
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-text-muted">
                      Deleted at {item.deletedAt?.slice(0, 19).replace('T', ' ')} • Reason: {item.reason || '—'}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => void restoreItem(item.entity, item.id)}>
                    <RotateCcw className="h-3.5 w-3.5" /> Restore
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
