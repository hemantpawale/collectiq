import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  Trash2,
  Wifi,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, FloatingInput } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { CallDoctorPanel } from './CallDoctorPanel';

interface EndpointItem {
  id: string;
  endpointId: string;
  username: string;
  sipUri: string;
  agentName: string;
  registered: boolean;
}

interface RoleDialPolicyItem {
  canDial: boolean;
  freeDial: boolean;
}

interface ComplianceConfig {
  callingHoursStart: string;
  callingHoursEnd: string;
  enforceCallingHours: boolean;
  timezone: string;
  maxDailyAttemptsPerAccount: number;
  recordingEnabled: boolean;
  enforceDnd: boolean;
  enableCampaigns: boolean;
  outboundKillSwitch: boolean;
  dialMode: 'live' | 'test';
  testAllowList: string[];
  roleDialPolicy?: Record<string, RoleDialPolicyItem>;
  minWalletBalanceInr: number;
  lowWalletWarningInr: number;
  maxCps: number;
  maxConcurrency: number;
  dailyOrgCallCap: number;
  perAgentDailyCallCap?: number;
  perAgentDailyMinuteCap: number;
  rateLimitPerMinute?: number;
}

interface CampaignItem {
  id: string;
  name: string;
  callerId: string;
  status: string;
  pacingCallsPerMin: number;
  totalLeads: number;
  dialed: number;
  connected: number;
  dndSkipped: number;
}

export function TelephonySettingsPage() {
  const currentUser = useAuthStore((s) => s.user);
  const isSuperAdmin = currentUser?.role === 'Super Admin';
  const [activeTab, setActiveTab] = useState<'settings' | 'doctor'>('settings');
  const addToast = useUIStore((s) => s.addToast);
  const [health, setHealth] = useState<{
    providerMode: string;
    registeredAgents: number;
    totalEndpoints: number;
    apiErrorRatePct: number;
    lastWebhook: { event: string; receivedAt: string } | null;
  } | null>(null);
  const [endpoints, setEndpoints] = useState<EndpointItem[]>([]);
  const [numbers, setNumbers] = useState<
    {
      id: string;
      number: string;
      label: string;
      region?: string;
      status?: string;
      attachedToApp?: boolean;
      isActiveInApp?: boolean;
      isDefault?: boolean;
    }[]
  >([]);
  const [compliance, setCompliance] = useState<ComplianceConfig | null>(null);
  const [dndList, setDndList] = useState<string[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [dndInput, setDndInput] = useState('');
  const [epUser, setEpUser] = useState('');
  const [epPass, setEpPass] = useState('');
  const [epAgent, setEpAgent] = useState('');
  const [campName, setCampName] = useState('');
  const [campLeads, setCampLeads] = useState('+919820111222\n+919999990001\n+919820333444');

  const load = useCallback(async () => {
    const [h, ep, didRes, comp, camp] = await Promise.all([
      apiFetch<typeof health>('/telephony/health'),
      apiFetch<{ endpoints: EndpointItem[]; numbers: typeof numbers }>(
        '/telephony/endpoints',
      ),
      apiFetch<{ dids: typeof numbers }>('/dids').catch(() => ({ dids: [] })),
      apiFetch<{ compliance: ComplianceConfig; dndList: string[] }>('/telephony/compliance'),
      apiFetch<{ campaigns: CampaignItem[] }>('/telephony/campaigns'),
    ]);
    setHealth(h);
    setEndpoints(ep.endpoints);
    setNumbers(didRes.dids.length > 0 ? didRes.dids : ep.numbers);
    setCompliance(comp.compliance);
    setDndList(comp.dndList);
    setCampaigns(camp.campaigns);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleTestConnection = async () => {
    const res = await apiFetch<{ ok: boolean; message: string; latencyMs: number }>(
      '/telephony/test-connection',
      { method: 'POST' },
    );
    addToast({
      title: res.ok ? 'Vobiz Connection OK' : 'Connection Failed',
      description: `${res.message} (${res.latencyMs}ms)`,
      variant: res.ok ? 'success' : 'error',
    });
  };

  const handleTestWebhook = async () => {
    await apiFetch('/telephony/test-webhook', { method: 'POST' });
    addToast({ title: 'Test webhook recorded', variant: 'success' });
    void load();
  };

  const handleSyncCdr = async () => {
    const res = await apiFetch<{ synced: number; updated: number }>('/telephony/cdr/sync', {
      method: 'POST',
    });
    addToast({
      title: 'CDR Sync Complete',
      description: `Synced ${res.synced} CDRs (${res.updated} updated).`,
      variant: 'success',
    });
  };

  const handleSaveCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!compliance) return;
    await apiFetch('/telephony/compliance', {
      method: 'PATCH',
      body: JSON.stringify(compliance),
    });
    addToast({ title: 'Compliance rules saved', variant: 'success' });
  };

  const handleAddDnd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dndInput.trim()) return;
    try {
      const res = await apiFetch<{ dndList: string[] }>('/telephony/dnd', {
        method: 'POST',
        body: JSON.stringify({ phone: dndInput }),
      });
      setDndList(res.dndList);
      setDndInput('');
      addToast({ title: 'Number added to DND list', variant: 'success' });
    } catch (err) {
      addToast({ title: err instanceof Error ? err.message : 'Invalid number', variant: 'error' });
    }
  };

  const handleCreateEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!epUser || !epPass || !epAgent) return;
    await apiFetch('/telephony/endpoints', {
      method: 'POST',
      body: JSON.stringify({
        username: epUser,
        password: epPass,
        agentId: `usr-${Date.now()}`,
        agentName: epAgent,
      }),
    });
    setEpUser('');
    setEpPass('');
    setEpAgent('');
    addToast({ title: 'SIP endpoint provisioned', variant: 'success' });
    void load();
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campName.trim()) return;
    const leads = campLeads.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    await apiFetch('/telephony/campaigns', {
      method: 'POST',
      body: JSON.stringify({
        name: campName,
        callerId: numbers[0]?.number || '+918045681001',
        pacingCallsPerMin: 10,
        leads,
      }),
    });
    setCampName('');
    addToast({ title: 'Campaign created (DND scrubbed)', variant: 'success' });
    void load();
  };

  const webhookBase = `${window.location.origin}/webhooks/vobiz`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Telephony Settings, Compliance & Campaigns"
        breadcrumbs={['Telephony', 'Settings']}
        onRefresh={() => void load()}
        actions={
          <div className="flex rounded-control border border-border bg-bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'settings' ? 'bg-primary text-white' : 'text-text-muted hover:text-text'
              }`}
            >
              Settings &amp; Compliance
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('doctor')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'doctor' ? 'bg-primary text-white' : 'text-text-muted hover:text-text'
              }`}
            >
              <Stethoscope className="h-3.5 w-3.5" /> Call Doctor
            </button>
          </div>
        }
      />

      {activeTab === 'doctor' ? (
        <CallDoctorPanel />
      ) : (
        <>

      {!isSuperAdmin && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-primary/20 bg-primary-soft p-4">
          <div>
            <p className="text-xs font-bold text-text">
              Your Assigned Mobile Number:{' '}
              <span className="font-mono text-primary">
                {currentUser?.assignedMobileNumber || 'Not assigned'}
              </span>
            </p>
            <p className="mt-0.5 text-xs text-text-secondary">
              To update or change your assigned mobile number, please contact your Super Admin.
            </p>
          </div>
          <Badge variant="info">Read-Only</Badge>
        </Card>
      )}

      {/* Health & Quick Actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-text-muted">Provider Mode</p>
          <p className="mt-1 text-lg font-bold uppercase text-primary">{health?.providerMode || 'vobiz'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-text-muted">SIP Registered Agents</p>
          <p className="mt-1 text-lg font-bold text-success-fg">
            {health?.registeredAgents ?? 0} / {health?.totalEndpoints ?? 0}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-text-muted">API Error Rate</p>
          <p className="mt-1 text-lg font-bold text-text">{health?.apiErrorRatePct ?? 0}%</p>
        </Card>
        <Card className="flex flex-wrap items-center gap-2 p-4">
          <Button size="sm" variant="outline" onClick={() => void handleTestConnection()}>
            <Wifi className="h-3.5 w-3.5" /> Test Vobiz
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleSyncCdr()}>
            <RefreshCw className="h-3.5 w-3.5" /> Sync CDRs
          </Button>
          <Button size="sm" onClick={() => setActiveTab('doctor')}>
            <Stethoscope className="h-3.5 w-3.5" /> Call Doctor
          </Button>
        </Card>
      </div>

      {/* Webhooks & Numbers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-text">
              <Activity className="h-4 w-4 text-primary" /> Vobiz Webhook URLs
            </h2>
            <div className="flex gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const res = await apiFetch<{ message: string }>('/telephony/application/setup', {
                    method: 'POST',
                  });
                  addToast({ title: 'Vobiz Application', description: res.message, variant: 'success' });
                }}
              >
                Setup App
              </Button>
              <Button size="sm" variant="outline" onClick={() => void handleTestWebhook()}>
                Test Webhook
              </Button>
            </div>
          </div>
          <div className="space-y-1.5 rounded-xl border border-border bg-bg p-3 font-mono text-[11px]">
            <p>Answer URL: {webhookBase}/answer</p>
            <p>Hangup URL: {webhookBase}/hangup</p>
            <p>Status URL: {webhookBase}/status</p>
            <p>Recording URL: {webhookBase}/recording</p>
          </div>
          <div className="flex items-center justify-between pt-2">
            <h3 className="font-semibold text-text">Phone Numbers (VOBIZ DIDs)</h3>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const res = await apiFetch<{ dids: typeof numbers }>('/dids/sync', { method: 'POST' });
                setNumbers(res.dids);
                addToast({ title: 'VOBIZ DIDs synced', description: `${res.dids.length} number(s) up to date.`, variant: 'success' });
              }}
            >
              <RefreshCw className="h-3 w-3" /> Sync DIDs
            </Button>
          </div>
          <div className="space-y-1.5">
            {numbers.map((n) => (
              <div key={n.id || n.number} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                <div>
                  <span className="font-mono font-semibold text-primary">{n.number}</span>
                  <span className="ml-2 text-text-muted">{n.region || 'India'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={n.attachedToApp ? 'success' : 'warning'}>
                    {n.attachedToApp ? 'Attached' : 'Unlinked'}
                  </Badge>
                  {!n.attachedToApp && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await apiFetch(`/dids/${encodeURIComponent(n.number)}/attach`, { method: 'POST' });
                        addToast({ title: `Attached ${n.number} to Vobiz App`, variant: 'success' });
                        void load();
                      }}
                    >
                      Attach
                    </Button>
                  )}
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={n.isActiveInApp !== false}
                      onChange={async (e) => {
                        await apiFetch(`/dids/${encodeURIComponent(n.number)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ isActiveInApp: e.target.checked }),
                        });
                        void load();
                      }}
                    />
                    Visible
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      name="defaultDid"
                      checked={Boolean(n.isDefault)}
                      onChange={async () => {
                        await apiFetch(`/dids/${encodeURIComponent(n.number)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ isDefault: true }),
                        });
                        void load();
                      }}
                    />
                    Default
                  </label>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Compliance & DND */}
        <Card className="p-5 space-y-4 text-xs">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text">
            <ShieldAlert className="h-4 w-4 text-warning-fg" /> India Collections Compliance &amp; DND
          </h2>
          {compliance && (
            <form onSubmit={handleSaveCompliance} className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-text-muted">Calling Start (IST)</label>
                <input
                  type="time"
                  value={compliance.callingHoursStart}
                  onChange={(e) => setCompliance({ ...compliance, callingHoursStart: e.target.value })}
                  className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-muted">Calling End (IST)</label>
                <input
                  type="time"
                  value={compliance.callingHoursEnd}
                  onChange={(e) => setCompliance({ ...compliance, callingHoursEnd: e.target.value })}
                  className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-muted">Max Attempts / Day</label>
                <input
                  type="number"
                  value={compliance.maxDailyAttemptsPerAccount}
                  onChange={(e) =>
                    setCompliance({ ...compliance, maxDailyAttemptsPerAccount: Number(e.target.value) })
                  }
                  className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                />
              </div>
              <div className="flex flex-col justify-center gap-1.5">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(compliance.enforceCallingHours)}
                    onChange={(e) => setCompliance({ ...compliance, enforceCallingHours: e.target.checked })}
                  />
                  Enforce Calling Hours Window (IST)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={compliance.recordingEnabled}
                    onChange={(e) => setCompliance({ ...compliance, recordingEnabled: e.target.checked })}
                  />
                  Call Recording Enabled
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={compliance.enforceDnd}
                    onChange={(e) => setCompliance({ ...compliance, enforceDnd: e.target.checked })}
                  />
                  Enforce DND Scrub
                </label>
              </div>
              <div>
                <label className="mb-1 block text-text-muted">Min Wallet Balance (₹)</label>
                <input
                  type="number"
                  value={compliance.minWalletBalanceInr}
                  onChange={(e) =>
                    setCompliance({ ...compliance, minWalletBalanceInr: Number(e.target.value) })
                  }
                  className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-muted">Max CPS / Concurrency</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    aria-label="Max CPS"
                    value={compliance.maxCps}
                    onChange={(e) => setCompliance({ ...compliance, maxCps: Number(e.target.value) })}
                    className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                  />
                  <input
                    type="number"
                    aria-label="Max Concurrency"
                    value={compliance.maxConcurrency}
                    onChange={(e) =>
                      setCompliance({ ...compliance, maxConcurrency: Number(e.target.value) })
                    }
                    className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-text-muted">Org Daily Call Cap</label>
                <input
                  type="number"
                  value={compliance.dailyOrgCallCap}
                  onChange={(e) =>
                    setCompliance({ ...compliance, dailyOrgCallCap: Number(e.target.value) })
                  }
                  className="min-h-[38px] w-full rounded-lg border border-border bg-bg px-2.5"
                />
              </div>
              <div className="flex items-center">
                <label className="flex items-center gap-2 font-semibold text-danger">
                  <input
                    type="checkbox"
                    checked={compliance.outboundKillSwitch}
                    onChange={(e) =>
                      setCompliance({ ...compliance, outboundKillSwitch: e.target.checked })
                    }
                  />
                  Outbound Kill Switch (Disable All Outbound)
                </label>
              </div>
              <div className="col-span-2 space-y-3 rounded-lg border border-border bg-bg p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-text">Production Dial Mode Policy</p>
                    <p className="text-[11px] text-text-muted">
                      LIVE allows dialing any valid customer number. Switch to TEST only for temporary sandbox testing.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 font-semibold text-emerald-600 cursor-pointer">
                      <input
                        type="radio"
                        name="dialMode"
                        value="live"
                        checked={compliance.dialMode !== 'test'}
                        onChange={() => setCompliance({ ...compliance, dialMode: 'live' })}
                      />
                      LIVE (Production)
                    </label>
                    <label className="flex items-center gap-1.5 font-semibold text-amber-600 cursor-pointer">
                      <input
                        type="radio"
                        name="dialMode"
                        value="test"
                        checked={compliance.dialMode === 'test'}
                        onChange={() => setCompliance({ ...compliance, dialMode: 'test' })}
                      />
                      TEST (Allow-List Only)
                    </label>
                  </div>
                </div>

                {compliance.dialMode === 'test' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-text-muted">
                      Test Allow-List Numbers (comma-separated E.164, used only when TEST mode is ON)
                    </label>
                    <input
                      type="text"
                      value={(compliance.testAllowList || []).join(', ')}
                      onChange={(e) =>
                        setCompliance({
                          ...compliance,
                          testAllowList: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="min-h-[38px] w-full rounded-lg border border-border bg-bg-surface px-2.5 text-xs"
                    />
                  </div>
                )}

                <div className="border-t border-border pt-2">
                  <p className="mb-1.5 font-semibold text-text">Role Dial Permissions</p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {Object.entries(
                      compliance.roleDialPolicy || {
                        'Super Admin': { canDial: true, freeDial: true },
                        Admin: { canDial: true, freeDial: true },
                        Manager: { canDial: true, freeDial: true },
                        'Agency Admin': { canDial: true, freeDial: true },
                        Employee: { canDial: true, freeDial: false },
                        FOS: { canDial: true, freeDial: false },
                      },
                    ).map(([roleName, perms]) => {
                      const locked = roleName === 'Super Admin';
                      return (
                        <div key={roleName} className="flex items-center justify-between rounded border border-border bg-bg-surface px-2.5 py-1.5">
                          <span className="font-medium text-text">{roleName}</span>
                          <div className="flex items-center gap-3">
                            <label className="flex items-center gap-1 text-[11px]">
                              <input
                                type="checkbox"
                                disabled={locked}
                                checked={perms.canDial}
                                onChange={(e) =>
                                  setCompliance({
                                    ...compliance,
                                    roleDialPolicy: {
                                      ...(compliance.roleDialPolicy || {}),
                                      [roleName]: { ...perms, canDial: e.target.checked },
                                    },
                                  })
                                }
                              />
                              Dial
                            </label>
                            <label className="flex items-center gap-1 text-[11px]">
                              <input
                                type="checkbox"
                                disabled={locked}
                                checked={perms.freeDial}
                                onChange={(e) =>
                                  setCompliance({
                                    ...compliance,
                                    roleDialPolicy: {
                                      ...(compliance.roleDialPolicy || {}),
                                      [roleName]: { ...perms, freeDial: e.target.checked },
                                    },
                                  })
                                }
                              />
                              Free Dial
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              <Button type="submit" size="sm" className="col-span-2" disabled={!isSuperAdmin}>
                {isSuperAdmin ? 'Save Compliance & Safeguards' : 'Super Admin Only'}
              </Button>
            </form>
          )}

          <form onSubmit={handleAddDnd} className="flex gap-2 border-t border-border pt-3">
            <input
              type="text"
              placeholder="Add DND number (+91...)"
              value={dndInput}
              onChange={(e) => setDndInput(e.target.value)}
              className="flex-1 rounded-lg border border-border bg-bg px-2.5 py-2"
            />
            <Button type="submit" size="sm" variant="outline">
              Add DND
            </Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {dndList.map((num) => (
              <span
                key={num}
                className="inline-flex items-center gap-1 rounded-full border border-danger/30 bg-danger/10 px-2.5 py-1 text-[11px] font-medium text-danger"
              >
                {num}
                <button
                  type="button"
                  onClick={async () => {
                    const res = await apiFetch<{ dndList: string[] }>(
                      `/telephony/dnd/${encodeURIComponent(num)}`,
                      { method: 'DELETE' },
                    );
                    setDndList(res.dndList);
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </Card>
      </div>

      {/* SIP Endpoints & Campaigns */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5 space-y-4 text-xs">
          <h2 className="text-base font-semibold text-text">SIP Endpoints ({endpoints.length})</h2>
          <form onSubmit={handleCreateEndpoint} className="grid grid-cols-3 gap-2">
            <FloatingInput label="Username" value={epUser} onChange={(e) => setEpUser(e.target.value)} />
            <FloatingInput label="Password" type="password" value={epPass} onChange={(e) => setEpPass(e.target.value)} />
            <FloatingInput label="Agent Name" value={epAgent} onChange={(e) => setEpAgent(e.target.value)} />
            <Button type="submit" size="sm" className="col-span-3">
              <Plus className="h-3.5 w-3.5" /> Create Endpoint
            </Button>
          </form>
          <div className="max-h-56 space-y-2 overflow-y-auto">
            {endpoints.map((ep) => (
              <div key={ep.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                <div>
                  <p className="font-semibold text-text">{ep.agentName}</p>
                  <p className="text-[11px] text-text-muted">{ep.sipUri}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={ep.registered ? 'success' : 'warning'}>
                    {ep.registered ? 'Registered' : 'Offline'}
                  </Badge>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/telephony/endpoints/${ep.id}`, { method: 'DELETE' });
                      void load();
                    }}
                    className="text-text-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {compliance?.enableCampaigns && (
          <Card className="p-5 space-y-4 text-xs">
            <h2 className="text-base font-semibold text-text">Bulk Outbound Campaigns (DND Scrubbed)</h2>
            <form onSubmit={handleCreateCampaign} className="space-y-2">
              <FloatingInput label="Campaign Name" value={campName} onChange={(e) => setCampName(e.target.value)} />
              <textarea
                rows={2}
                value={campLeads}
                onChange={(e) => setCampLeads(e.target.value)}
                placeholder="Paste phone numbers (one per line or CSV)..."
                className="w-full rounded-lg border border-border bg-bg p-2.5 text-xs"
              />
              <Button type="submit" size="sm" className="w-full">
                Create &amp; Scrub Campaign
              </Button>
            </form>
            <div className="space-y-2">
              {campaigns.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div>
                    <p className="font-semibold text-text">{c.name}</p>
                    <p className="text-[11px] text-text-muted">
                      Leads: {c.totalLeads} • Dialed: {c.dialed} • Connected: {c.connected} • DND Skipped: {c.dndSkipped}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await apiFetch(`/telephony/campaigns/${c.id}/toggle`, { method: 'POST' });
                      void load();
                    }}
                  >
                    <Play className="h-3 w-3" /> {c.status === 'Running' ? 'Pause' : 'Run'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
        </>
      )}
    </div>
  );
}
