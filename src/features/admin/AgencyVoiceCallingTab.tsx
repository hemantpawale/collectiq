import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import {
  AgencyLenderVoicePolicy,
  AgencyVoiceConfig,
  VoiceControlledTestCall,
  VoiceProviderRoute,
  VoiceRouteCostSummary,
  VoiceRouteReadiness,
} from '@/types';

interface VoiceCallingResponse {
  agency: { id: string; name: string; code: string };
  config: AgencyVoiceConfig;
  routeReadiness: {
    vobiz: VoiceRouteReadiness;
    jiobusiness_sip: VoiceRouteReadiness;
  };
  provisionedIdentities: {
    vobiz: Array<{ number: string; source: string; status: string }>;
    jiobusiness_sip: Array<{ number: string; source: string; status: string }>;
  };
  controlledTests: VoiceControlledTestCall[];
  costComparison: VoiceRouteCostSummary[];
  testTargetConfigured: boolean;
  testTargetMasked: string | null;
}

function stateBadgeVariant(state: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (state === 'active' || state === 'verified_otp' || state === 'verified_manual' || state === 'confirmed') {
    return 'success';
  }
  if (state === 'ready_for_test' || state === 'otp_pending' || state === 'initiated') {
    return 'warning';
  }
  if (state === 'failed') return 'danger';
  return 'neutral';
}

function formatInr(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `₹${val.toFixed(2)}`;
}

export function AgencyVoiceCallingTab({ agencyId }: { agencyId: string }) {
  const addToast = useUIStore((s) => s.addToast);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<VoiceCallingResponse | null>(null);

  // Form states
  const [callbackNumber, setCallbackNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [manualEvidence, setManualEvidence] = useState('');
  const [transferDestination, setTransferDestination] = useState('');
  const [transferEnabled, setTransferEnabled] = useState(false);
  const [transferRequirePolicy, setTransferRequirePolicy] = useState(true);
  const [providerRoute, setProviderRoute] = useState<VoiceProviderRoute>('vobiz');
  const [outboundCallerId, setOutboundCallerId] = useState('');
  const [carrierApprovalDocRef, setCarrierApprovalDocRef] = useState('');
  const [jioSipDomain, setJioSipDomain] = useState('');
  const [jioSipTrunkId, setJioSipTrunkId] = useState('');
  const [jioMediaGw, setJioMediaGw] = useState('');
  const [jioAuthUser, setJioAuthUser] = useState('');
  const [inboundEnabled, setInboundEnabled] = useState(false);
  const [inboundMode, setInboundMode] = useState<'disabled' | 'forwarded_ai_did' | 'inbound_sip'>('disabled');
  const [inboundAiDid, setInboundAiDid] = useState('');
  const [inboundVerified, setInboundVerified] = useState(false);
  const [lenderPolicies, setLenderPolicies] = useState<AgencyLenderVoicePolicy[]>([]);
  const [confirmCallerIdMap, setConfirmCallerIdMap] = useState<Record<string, string>>({});

  const loadVoiceConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<VoiceCallingResponse>(`/superadmin/agencies/${agencyId}/voice-calling`);
      setData(res);
      const c = res.config;
      setCallbackNumber(c.callbackNumber || '');
      setTransferDestination(c.transferDestination || '');
      setTransferEnabled(c.transferEnabled);
      setTransferRequirePolicy(c.transferRequirePolicy);
      setProviderRoute(c.providerRoute);
      setOutboundCallerId(c.outboundCallerId || '');
      setCarrierApprovalDocRef(c.carrierApprovalDocRef || '');
      setJioSipDomain(c.jioSip?.sipDomain || '');
      setJioSipTrunkId(c.jioSip?.sipTrunkId || '');
      setJioMediaGw(c.jioSip?.mediaGatewayUrl || '');
      setJioAuthUser(c.jioSip?.authUsername || '');
      setInboundEnabled(c.inboundForwarding?.enabled || false);
      setInboundMode(c.inboundForwarding?.mode || 'disabled');
      setInboundAiDid(c.inboundForwarding?.inboundAiDid || '');
      setInboundVerified(c.inboundForwarding?.forwardingVerified || false);
      setLenderPolicies(c.lenderPolicies || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load voice calling configuration');
    } finally {
      setLoading(false);
    }
  }, [agencyId]);

  useEffect(() => {
    void loadVoiceConfig();
  }, [loadVoiceConfig]);

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      await apiFetch(`/superadmin/agencies/${agencyId}/voice-calling`, {
        method: 'PUT',
        body: JSON.stringify({
          callbackNumber: callbackNumber.trim() || null,
          transferDestination: transferDestination.trim() || null,
          transferEnabled,
          transferRequirePolicy,
          providerRoute,
          outboundCallerId: outboundCallerId.trim() || null,
          carrierApprovalDocRef: carrierApprovalDocRef.trim() || null,
          jioSip: {
            sipDomain: jioSipDomain.trim() || null,
            sipTrunkId: jioSipTrunkId.trim() || null,
            outboundProxy: data?.config.jioSip?.outboundProxy || null,
            mediaGatewayUrl: jioMediaGw.trim() || null,
            authUsername: jioAuthUser.trim() || null,
            transport: data?.config.jioSip?.transport || 'TLS',
          },
          inboundForwarding: {
            enabled: inboundEnabled,
            mode: inboundEnabled ? inboundMode : 'disabled',
            inboundAiDid: inboundAiDid.trim() || null,
            forwardingVerified: inboundVerified,
            notes: data?.config.inboundForwarding?.notes || '',
          },
          lenderPolicies,
        }),
      });
      addToast({ title: 'Voice calling settings saved', variant: 'success' });
      await loadVoiceConfig();
    } catch (err) {
      addToast({
        title: 'Unable to save voice settings',
        description: err instanceof Error ? err.message : 'Validation failed',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyCallback = async (mode: 'otp_send' | 'otp_confirm' | 'manual') => {
    setSaving(true);
    try {
      const res = await apiFetch<{ message?: string }>(
        `/superadmin/agencies/${agencyId}/voice-calling/verify-callback`,
        {
          method: 'POST',
          body: JSON.stringify({
            mode,
            otpCode: mode === 'otp_confirm' ? otpCode : undefined,
            evidence: mode === 'manual' ? manualEvidence : undefined,
          }),
        },
      );
      addToast({
        title: mode === 'otp_send' ? 'OTP challenge generated' : 'Callback number verified',
        description: res.message,
        variant: 'success',
      });
      setOtpCode('');
      await loadVoiceConfig();
    } catch (err) {
      addToast({
        title: 'Verification failed',
        description: err instanceof Error ? err.message : 'Check input and try again',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleControlledTest = async () => {
    setSaving(true);
    try {
      await apiFetch(`/superadmin/agencies/${agencyId}/voice-calling/controlled-test`, {
        method: 'POST',
      });
      addToast({
        title: 'Controlled test call initiated',
        description: 'Verify the caller ID displayed on the receiving phone and confirm below.',
        variant: 'success',
      });
      await loadVoiceConfig();
    } catch (err) {
      addToast({
        title: 'Controlled test blocked/failed',
        description: err instanceof Error ? err.message : 'Unable to initiate test call',
        variant: 'error',
      });
      await loadVoiceConfig();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDisplayedCallerId = async (testCallId: string) => {
    const displayedCallerId = (confirmCallerIdMap[testCallId] || '').trim();
    if (!displayedCallerId) {
      addToast({ title: 'Enter the caller ID shown on the test phone', variant: 'error' });
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/superadmin/agencies/${agencyId}/voice-calling/confirm-test-caller-id`, {
        method: 'POST',
        body: JSON.stringify({ testCallId, displayedCallerId }),
      });
      addToast({ title: 'Outbound Caller ID verified & activated', variant: 'success' });
      await loadVoiceConfig();
    } catch (err) {
      addToast({
        title: 'Confirmation failed',
        description: err instanceof Error ? err.message : 'Caller ID mismatch',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddLenderPolicy = () => {
    setLenderPolicies((prev) => [
      ...prev,
      {
        lenderId: `lender-${prev.length + 1}`,
        lenderName: '',
        require1600Series: false,
        approvedRoute: 'vobiz',
        approvedCallPurposes: ['collections'],
        approvedCallerIds: outboundCallerId ? [outboundCallerId] : [],
        transferAllowed: true,
      },
    ]);
  };

  if (loading) {
    return (
      <Card className="p-6 text-sm text-text-muted">
        Loading agency voice calling configuration...
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card className="space-y-3 p-6">
        <p className="text-sm text-danger">{error || 'Unable to load voice calling configuration.'}</p>
        <Button size="sm" variant="outline" onClick={() => void loadVoiceConfig()}>
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </Button>
      </Card>
    );
  }

  const { config, routeReadiness, provisionedIdentities, controlledTests, costComparison } = data;
  const activeRouteReadiness = routeReadiness[providerRoute];

  return (
    <div className="space-y-5">
      {/* Top Status & Save Bar */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-text">Agency Voice Calling &amp; Number Governance</h3>
            <Badge variant={stateBadgeVariant(config.outboundIdentityState)}>
              {config.outboundIdentityState.replace(/_/g, ' ')}
            </Badge>
          </div>
          <p className="text-xs text-text-muted">
            Three separate number roles enforced server-side. Saving a callback number never changes outbound AI caller ID.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void loadVoiceConfig()} disabled={saving}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => void handleSaveConfig()} disabled={saving}>
            Save Voice Configuration
          </Button>
        </div>
      </Card>

      {/* Role 1 & Role 2 */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Role 1: Agency Callback Number */}
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-text">
              <PhoneIncoming className="h-4 w-4 text-primary" /> 1. Agency Callback Number (+91)
            </h4>
            <Badge variant={stateBadgeVariant(config.callbackVerificationStatus)}>
              {config.callbackVerificationStatus.replace(/_/g, ' ')}
            </Badge>
          </div>
          <p className="text-xs text-text-muted">
            Real Indian mobile assigned for customer callbacks. Possession verification is separate from outbound CLI authorization.
          </p>
          <div className="space-y-2">
            <label className="block text-xs font-medium text-text">Callback Mobile (+91)</label>
            <input
              type="text"
              value={callbackNumber}
              onChange={(e) => setCallbackNumber(e.target.value)}
              placeholder="+9198XXXXXXXX"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
            />
          </div>
          <div className="space-y-2 rounded-lg border border-border bg-bg-subtle p-3">
            <p className="text-xs font-medium text-text">Possession Verification (OTP or Manual Evidence)</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => void handleVerifyCallback('otp_send')} disabled={saving || !config.callbackNumber}>
                Send OTP
              </Button>
              <input
                type="text"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="6-digit OTP"
                className="w-28 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-text"
              />
              <Button size="sm" variant="outline" onClick={() => void handleVerifyCallback('otp_confirm')} disabled={saving || !otpCode}>
                Confirm OTP
              </Button>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <input
                type="text"
                value={manualEvidence}
                onChange={(e) => setManualEvidence(e.target.value)}
                placeholder="Manual verification evidence / ticket ref"
                className="flex-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-text"
              />
              <Button size="sm" variant="outline" onClick={() => void handleVerifyCallback('manual')} disabled={saving || manualEvidence.trim().length < 5}>
                Record Manual Verification
              </Button>
            </div>
            {config.callbackVerificationEvidence && (
              <p className="text-[11px] text-text-muted">
                Evidence: {config.callbackVerificationEvidence} ({config.callbackVerifiedBy || 'Admin'})
              </p>
            )}
          </div>
        </Card>

        {/* Role 2: Human Transfer Destination */}
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 text-sm font-semibold text-text">
              <ArrowRightLeft className="h-4 w-4 text-primary" /> 2. Human Transfer Destination
            </h4>
            <Badge variant={transferEnabled && transferDestination ? 'success' : 'neutral'}>
              {transferEnabled && transferDestination ? 'active' : 'disabled'}
            </Badge>
          </div>
          <p className="text-xs text-text-muted">
            Destination number for AI-to-human call transfers when provider, lender policy, and agency settings permit. Transfer legs are billed &amp; logged independently.
          </p>
          <div className="space-y-2">
            <label className="block text-xs font-medium text-text">Transfer Target (+91)</label>
            <input
              type="text"
              value={transferDestination}
              onChange={(e) => setTransferDestination(e.target.value)}
              placeholder="+9198XXXXXXXX"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-text">
            <input
              type="checkbox"
              checked={transferEnabled}
              onChange={(e) => setTransferEnabled(e.target.checked)}
            />
            Allow AI-to-human call transfers for this agency
          </label>
          <label className="flex items-center gap-2 text-xs text-text">
            <input
              type="checkbox"
              checked={transferRequirePolicy}
              onChange={(e) => setTransferRequirePolicy(e.target.checked)}
            />
            Enforce lender policy &amp; target destination lock on transfer
          </label>
        </Card>
      </div>

      {/* Role 3: Provider Route & Outbound AI Caller ID */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-text">
            <PhoneCall className="h-4 w-4 text-primary" /> 3. Outbound AI Caller ID &amp; Telephony Route
          </h4>
          <Badge variant={stateBadgeVariant(activeRouteReadiness.status)}>
            {activeRouteReadiness.label}: {activeRouteReadiness.status.replace(/_/g, ' ')}
          </Badge>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text">Voice Provider Route</label>
            <select
              value={providerRoute}
              onChange={(e) => setProviderRoute(e.target.value as VoiceProviderRoute)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
            >
              <option value="vobiz">VoBiz Voice &amp; WebRTC (Default)</option>
              <option value="jiobusiness_sip">JioBusiness SIP Trunk</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text">Outbound AI Caller ID</label>
            <input
              type="text"
              value={outboundCallerId}
              onChange={(e) => setOutboundCallerId(e.target.value)}
              placeholder="+9180XXXXXXXX or +911600XXXXXX"
              list={`provisioned-ids-${agencyId}`}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
            />
            <datalist id={`provisioned-ids-${agencyId}`}>
              {(provisionedIdentities[providerRoute] || []).map((id) => (
                <option key={id.number} value={id.number}>
                  {id.number} ({id.source})
                </option>
              ))}
            </datalist>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-text">Carrier Approval Document Ref</label>
            <input
              type="text"
              value={carrierApprovalDocRef}
              onChange={(e) => setCarrierApprovalDocRef(e.target.value)}
              placeholder="e.g. JIO-CLI-2026-001 or vobiz-did"
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text"
            />
          </div>
        </div>

        {providerRoute === 'jiobusiness_sip' && (
          <div className="space-y-3 rounded-lg border border-border bg-bg-subtle p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-text">JioBusiness SIP Trunk Configuration (Secrets stored in Render Env)</p>
              <Badge variant={routeReadiness.jiobusiness_sip.configured ? 'success' : 'warning'}>
                {routeReadiness.jiobusiness_sip.status.replace(/_/g, ' ')}
              </Badge>
            </div>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <input
                type="text"
                value={jioSipDomain}
                onChange={(e) => setJioSipDomain(e.target.value)}
                placeholder="SIP Domain / Host"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              />
              <input
                type="text"
                value={jioSipTrunkId}
                onChange={(e) => setJioSipTrunkId(e.target.value)}
                placeholder="SIP Trunk ID"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              />
              <input
                type="text"
                value={jioMediaGw}
                onChange={(e) => setJioMediaGw(e.target.value)}
                placeholder="AI Media Gateway / SBC URL"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              />
              <input
                type="text"
                value={jioAuthUser}
                onChange={(e) => setJioAuthUser(e.target.value)}
                placeholder="SIP Auth Username"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              />
            </div>
            {routeReadiness.jiobusiness_sip.missingRequirements.length > 0 && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <p className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" /> Remaining Requirements for JioBusiness SIP Activation:
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {routeReadiness.jiobusiness_sip.missingRequirements.map((req) => (
                    <li key={req}>{req}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Controlled Test Call */}
        <div className="space-y-3 rounded-lg border border-border bg-bg-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-text">
                <ShieldCheck className="h-4 w-4 text-primary" /> Controlled Test Call &amp; Caller ID Verification
              </p>
              <p className="text-[11px] text-text-muted">
                Restricted to configured internal test number:{' '}
                <span className="font-mono font-medium">
                  {data.testTargetConfigured ? data.testTargetMasked : 'Not configured (set VOICE_CONTROLLED_TEST_NUMBER)'}
                </span>
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleControlledTest()}
              disabled={saving || !data.testTargetConfigured || !config.outboundCallerId}
            >
              Run Controlled Test Call
            </Button>
          </div>

          {controlledTests.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-3">Route</th>
                    <th className="py-1.5 pr-3">Outbound ID</th>
                    <th className="py-1.5 pr-3">Provider Reported</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5">Confirm Displayed Caller ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {controlledTests.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 pr-3 font-mono">{t.providerRoute}</td>
                      <td className="py-2 pr-3 font-mono">{t.outboundCallerId}</td>
                      <td className="py-2 pr-3 font-mono">
                        {t.providerReportedCallerId || 'unverified'}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant={stateBadgeVariant(t.status)}>{t.status}</Badge>
                        {t.errorReason && <span className="ml-2 text-danger">{t.errorReason}</span>}
                      </td>
                      <td className="py-2">
                        {t.status === 'confirmed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed ({t.adminConfirmedDisplayedCallerId})
                          </span>
                        ) : t.status !== 'failed' ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={confirmCallerIdMap[t.id] || ''}
                              onChange={(e) =>
                                setConfirmCallerIdMap((prev) => ({ ...prev, [t.id]: e.target.value }))
                              }
                              placeholder="+91..."
                              className="w-32 rounded border border-border bg-surface px-2 py-1 text-xs"
                            />
                            <Button size="sm" onClick={() => void handleConfirmDisplayedCallerId(t.id)} disabled={saving}>
                              Activate
                            </Button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      {/* Lender Policies & Inbound Forwarding */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-text">Lender &amp; 1600-Series Policies</h4>
            <Button size="sm" variant="outline" onClick={handleAddLenderPolicy}>
              <Plus className="h-3.5 w-3.5" /> Add Lender Policy
            </Button>
          </div>
          {lenderPolicies.length === 0 ? (
            <p className="text-xs text-text-muted">No lender-specific routing overrides configured.</p>
          ) : (
            <div className="space-y-2.5">
              {lenderPolicies.map((lp, idx) => (
                <div key={idx} className="space-y-2 rounded-lg border border-border p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={lp.lenderName}
                      onChange={(e) =>
                        setLenderPolicies((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, lenderName: e.target.value } : item)),
                        )
                      }
                      placeholder="Lender Name"
                      className="flex-1 rounded border border-border bg-surface px-2 py-1"
                    />
                    <select
                      value={lp.approvedRoute}
                      onChange={(e) =>
                        setLenderPolicies((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, approvedRoute: e.target.value as VoiceProviderRoute } : item,
                          ),
                        )
                      }
                      className="rounded border border-border bg-surface px-2 py-1"
                    >
                      <option value="vobiz">VoBiz</option>
                      <option value="jiobusiness_sip">JioBusiness SIP</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setLenderPolicies((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-danger hover:opacity-80"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={lp.require1600Series}
                        onChange={(e) =>
                          setLenderPolicies((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, require1600Series: e.target.checked } : item)),
                          )
                        }
                      />
                      Require 1600-series CLI
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={lp.transferAllowed}
                        onChange={(e) =>
                          setLenderPolicies((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, transferAllowed: e.target.checked } : item)),
                          )
                        }
                      />
                      Permit human transfer
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-3 p-5">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-text">
            <PhoneForwarded className="h-4 w-4 text-primary" /> Separate Inbound AI Forwarding
          </h4>
          <p className="text-xs text-text-muted">
            Tracked &amp; billed as an independent inbound flow when carrier call forwarding or inbound SIP is enabled.
          </p>
          <label className="flex items-center gap-2 text-xs text-text">
            <input
              type="checkbox"
              checked={inboundEnabled}
              onChange={(e) => setInboundEnabled(e.target.checked)}
            />
            Enable inbound AI answering for forwarded agency calls
          </label>
          {inboundEnabled && (
            <div className="grid gap-3 md:grid-cols-2">
              <select
                value={inboundMode}
                onChange={(e) => setInboundMode(e.target.value as 'disabled' | 'forwarded_ai_did' | 'inbound_sip')}
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              >
                <option value="forwarded_ai_did">Carrier Forward to Approved AI DID</option>
                <option value="inbound_sip">Supported Inbound SIP Routing</option>
              </select>
              <input
                type="text"
                value={inboundAiDid}
                onChange={(e) => setInboundAiDid(e.target.value)}
                placeholder="Approved Inbound AI DID (+91...)"
                className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text"
              />
              <label className="col-span-full flex items-center gap-2 text-xs text-text">
                <input
                  type="checkbox"
                  checked={inboundVerified}
                  onChange={(e) => setInboundVerified(e.target.checked)}
                />
                Inbound agency routing verified
              </label>
            </div>
          )}
        </Card>
      </div>

      {/* Agency-Level Route Cost Comparison */}
      <Card className="space-y-3 p-5">
        <div>
          <h4 className="text-sm font-semibold text-text">Agency Voice Route Cost Comparison</h4>
          <p className="text-xs text-text-muted">
            Provider-confirmed charges vs estimates and missing cost data are explicitly labeled.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3 font-medium">Route</th>
                <th className="py-2 pr-3 font-medium">Total Calls</th>
                <th className="py-2 pr-3 font-medium">Connected</th>
                <th className="py-2 pr-3 font-medium">Connected Sec</th>
                <th className="py-2 pr-3 font-medium">Billed Sec</th>
                <th className="py-2 pr-3 font-medium">Telecom</th>
                <th className="py-2 pr-3 font-medium">AI Voice</th>
                <th className="py-2 pr-3 font-medium">Transfer</th>
                <th className="py-2 pr-3 font-medium">Total Cost</th>
                <th className="py-2 pr-3 font-medium">Cost / Connected AI Min</th>
                <th className="py-2 font-medium">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {costComparison.map((row) => (
                <tr key={row.providerRoute}>
                  <td className="py-2.5 pr-3 font-mono font-medium">{row.providerRoute}</td>
                  <td className="py-2.5 pr-3">{row.totalCalls}</td>
                  <td className="py-2.5 pr-3">{row.connectedCalls}</td>
                  <td className="py-2.5 pr-3">{row.connectedSeconds}s</td>
                  <td className="py-2.5 pr-3">{row.billedSeconds}s</td>
                  <td className="py-2.5 pr-3">{formatInr(row.telecomCostInr)}</td>
                  <td className="py-2.5 pr-3">{formatInr(row.aiVoiceCostInr)}</td>
                  <td className="py-2.5 pr-3">{formatInr(row.transferCostInr)}</td>
                  <td className="py-2.5 pr-3 font-semibold">{formatInr(row.totalCostInr)}</td>
                  <td className="py-2.5 pr-3">{formatInr(row.costPerConnectedAiMinuteInr)}</td>
                  <td className="py-2.5">
                    <Badge variant={row.costSource === 'provider_actual' ? 'success' : row.costSource === 'estimate' ? 'warning' : 'neutral'}>
                      {row.costSource}
                    </Badge>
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
