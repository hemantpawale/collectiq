import { useCallback, useEffect, useState } from 'react';
import { Archive, Building2, Check, Crown, Lock, Pencil, Phone, Plus, Trash2, Users, Wallet, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, ConfirmDialog } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { PlanStatus, SubscriptionPlan } from '@/types';

const DEFAULT_FEATURES = [
  'Softphone Calling',
  'Call Recordings & Playback',
  'CSV/Excel Reports',
  'Field Work & Auto Allocation',
  'Priority Support',
];

interface PlanFormState {
  planName: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  maxEmployeeSeats: number;
  includedCallingDids: number;
  includedVoiceCredits: number;
  overageRatePerMin: number;
  featuresJson: string[];
  status: PlanStatus;
  applyToExisting: boolean;
}

const EMPTY_FORM: PlanFormState = {
  planName: '',
  description: '',
  monthlyPrice: 2999,
  annualPrice: 29990,
  maxEmployeeSeats: 5,
  includedCallingDids: 2,
  includedVoiceCredits: 1000,
  overageRatePerMin: 0.6,
  featuresJson: ['Softphone Calling', 'Call Recordings & Playback', 'CSV/Excel Reports'],
  status: 'active',
  applyToExisting: false,
};

export function SubscriptionPlansPage() {
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin = user?.role === 'Super Admin';
  const addToast = useUIStore((s) => s.addToast);

  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [form, setForm] = useState<PlanFormState>(EMPTY_FORM);
  const [customFeature, setCustomFeature] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SubscriptionPlan | null>(null);

  const loadPlans = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ plans: SubscriptionPlan[] }>('/superadmin/subscription-plans');
      setPlans(res.plans);
    } catch (err) {
      addToast({
        title: 'Failed to load plans',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, addToast]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  if (!isSuperAdmin) {
    return (
      <div className="space-y-6">
        <PageHeader title="Access Restricted" breadcrumbs={['System']} />
        <Card className="flex items-center gap-3 border-danger/30 bg-danger-soft p-5 text-sm text-danger-fg">
          <Lock className="h-5 w-5 shrink-0" />
          <span>403 Forbidden: Subscription Plans &amp; Pricing is restricted to Super Admin.</span>
        </Card>
      </div>
    );
  }

  const openCreateModal = () => {
    setEditingPlan(null);
    setForm(EMPTY_FORM);
    setCustomFeature('');
    setModalOpen(true);
  };

  const openEditModal = (p: SubscriptionPlan) => {
    setEditingPlan(p);
    setForm({
      planName: p.planName,
      description: p.description || '',
      monthlyPrice: p.monthlyPrice,
      annualPrice: p.annualPrice ?? p.monthlyPrice * 10,
      maxEmployeeSeats: p.maxEmployeeSeats,
      includedCallingDids: p.includedCallingDids,
      includedVoiceCredits: p.includedVoiceCredits,
      overageRatePerMin: p.overageRatePerMin ?? 0.5,
      featuresJson: [...p.featuresJson],
      status: p.status,
      applyToExisting: false,
    });
    setCustomFeature('');
    setModalOpen(true);
  };

  const toggleFeature = (feat: string) => {
    setForm((prev) => ({
      ...prev,
      featuresJson: prev.featuresJson.includes(feat)
        ? prev.featuresJson.filter((f) => f !== feat)
        : [...prev.featuresJson, feat],
    }));
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        planName: form.planName,
        description: form.description,
        monthlyPrice: Number(form.monthlyPrice),
        annualPrice: Number(form.annualPrice),
        maxEmployeeSeats: Number(form.maxEmployeeSeats),
        includedCallingDids: Number(form.includedCallingDids),
        includedVoiceCredits: Number(form.includedVoiceCredits),
        overageRatePerMin: Number(form.overageRatePerMin),
        featuresJson: form.featuresJson,
        status: form.status,
        applyToExisting: form.applyToExisting,
      };
      if (editingPlan) {
        await apiFetch(`/superadmin/subscription-plans/${editingPlan.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        addToast({ title: `Updated "${form.planName}" plan`, variant: 'success' });
      } else {
        await apiFetch('/superadmin/subscription-plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        addToast({ title: `Created "${form.planName}" plan`, variant: 'success' });
      }
      setModalOpen(false);
      await loadPlans();
    } catch (err) {
      addToast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleDeleteOrArchive = async () => {
    if (!deleteTarget) return;
    try {
      if ((deleteTarget.activeAgenciesCount ?? 0) > 0) {
        await apiFetch(`/superadmin/subscription-plans/${deleteTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'archived' }),
        });
        addToast({ title: `Archived "${deleteTarget.planName}"`, variant: 'success' });
      } else {
        await apiFetch(`/superadmin/subscription-plans/${deleteTarget.id}`, {
          method: 'DELETE',
        });
        addToast({ title: `Deleted "${deleteTarget.planName}"`, variant: 'success' });
      }
      setDeleteTarget(null);
      await loadPlans();
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const allFeatureOptions = Array.from(new Set([...DEFAULT_FEATURES, ...form.featuresJson]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title="Subscription Plans & Pricing"
          breadcrumbs={['System', 'Subscription Plans']}
        />
        <Button onClick={openCreateModal}>
          <Plus className="h-4 w-4" /> Create New Plan
        </Button>
      </div>

      {loading ? (
        <p className="text-xs text-text-muted">Loading subscription plans...</p>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-text">
                      <Crown className="h-4 w-4 text-primary" />
                      {p.planName}
                    </h2>
                    {p.description && (
                      <p className="mt-0.5 text-xs text-text-muted">{p.description}</p>
                    )}
                  </div>
                  <Badge variant={p.status === 'active' ? 'success' : 'warning'}>
                    {p.status}
                  </Badge>
                </div>

                <div className="my-4 rounded-xl border border-border bg-bg p-3">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold text-text">
                      ₹{p.monthlyPrice.toLocaleString('en-IN')}
                    </span>
                    <span className="text-xs text-text-muted">/ month</span>
                  </div>
                  {p.annualPrice !== undefined && (
                    <p className="mt-0.5 text-[11px] text-text-secondary">
                      Annual: ₹{p.annualPrice.toLocaleString('en-IN')} / year
                    </p>
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-text-muted">
                      <Users className="h-3.5 w-3.5" /> Employee Seats
                    </span>
                    <span className="font-semibold text-text">Up to {p.maxEmployeeSeats}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-text-muted">
                      <Phone className="h-3.5 w-3.5" /> Included Calling DIDs
                    </span>
                    <span className="font-semibold text-text">{p.includedCallingDids} DIDs</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-text-muted">
                      <Wallet className="h-3.5 w-3.5" /> Included Voice Credits
                    </span>
                    <span className="font-semibold text-text">
                      ₹{p.includedVoiceCredits.toLocaleString('en-IN')} / mo
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-text-muted">
                      <Building2 className="h-3.5 w-3.5" /> Subscribed Agencies
                    </span>
                    <Badge variant="info">{p.activeAgenciesCount ?? 0} Agencies</Badge>
                  </div>
                </div>

                <div className="mt-4 border-t border-border pt-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    Included Features
                  </p>
                  <ul className="space-y-1.5 text-xs text-text-secondary">
                    {p.featuresJson.map((f) => (
                      <li key={f} className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 shrink-0 text-success" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-2 border-t border-border pt-3">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={() => openEditModal(p)}
                >
                  <Pencil className="h-3.5 w-3.5" /> Modify Plan
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Archive or delete ${p.planName}`}
                  onClick={() => setDeleteTarget(p)}
                >
                  {(p.activeAgenciesCount ?? 0) > 0 ? (
                    <Archive className="h-4 w-4 text-warning" />
                  ) : (
                    <Trash2 className="h-4 w-4 text-danger" />
                  )}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Modify Plan Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="max-h-[90vh] w-full max-w-lg overflow-y-auto p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-text">
                {editingPlan ? `Modify Plan — ${editingPlan.planName}` : 'Create Subscription Plan'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-text-muted" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Plan Name</label>
                  <input
                    required
                    value={form.planName}
                    onChange={(e) => setForm((f) => ({ ...f, planName: e.target.value }))}
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, status: e.target.value as PlanStatus }))
                    }
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  >
                    <option value="active">active</option>
                    <option value="archived">archived</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-medium text-text-muted">Description</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Monthly Price (₹)</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.monthlyPrice}
                    onChange={(e) => setForm((f) => ({ ...f, monthlyPrice: Number(e.target.value) }))}
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Annual Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.annualPrice}
                    onChange={(e) => setForm((f) => ({ ...f, annualPrice: Number(e.target.value) }))}
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Max Employee Seats</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={form.maxEmployeeSeats}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, maxEmployeeSeats: Number(e.target.value) }))
                    }
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Included Calling DIDs</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.includedCallingDids}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, includedCallingDids: Number(e.target.value) }))
                    }
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">
                    Included Voice Credits (₹)
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.includedVoiceCredits}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, includedVoiceCredits: Number(e.target.value) }))
                    }
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-text-muted">Overage Rate (₹/min)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.overageRatePerMin}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, overageRatePerMin: Number(e.target.value) }))
                    }
                    className="min-h-[38px] w-full rounded-control border border-border bg-bg-surface px-3"
                  />
                </div>
              </div>

              <div className="border-t border-border pt-3">
                <label className="mb-2 block font-medium text-text-muted">Included Features</label>
                <div className="space-y-1.5">
                  {allFeatureOptions.map((feat) => (
                    <label key={feat} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form.featuresJson.includes(feat)}
                        onChange={() => toggleFeature(feat)}
                      />
                      <span>{feat}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={customFeature}
                    onChange={(e) => setCustomFeature(e.target.value)}
                    placeholder="Add custom feature..."
                    className="min-h-[34px] flex-1 rounded-control border border-border bg-bg-surface px-2.5"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const trimmed = customFeature.trim();
                      if (trimmed && !form.featuresJson.includes(trimmed)) {
                        setForm((f) => ({ ...f, featuresJson: [...f.featuresJson, trimmed] }));
                        setCustomFeature('');
                      }
                    }}
                  >
                    Add
                  </Button>
                </div>
              </div>

              {editingPlan && (
                <label className="flex items-center gap-2 border-t border-border pt-3">
                  <input
                    type="checkbox"
                    checked={form.applyToExisting}
                    onChange={(e) => setForm((f) => ({ ...f, applyToExisting: e.target.checked }))}
                  />
                  <span>Sync updated seat &amp; credit limits to existing subscribed agencies</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit">{editingPlan ? 'Save Plan' : 'Create Plan'}</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          (deleteTarget?.activeAgenciesCount ?? 0) > 0
            ? 'Archive Subscription Plan?'
            : 'Delete Subscription Plan?'
        }
        description={
          (deleteTarget?.activeAgenciesCount ?? 0) > 0
            ? `"${deleteTarget?.planName}" currently has ${deleteTarget?.activeAgenciesCount} active agency subscription(s) and cannot be hard-deleted. Archive it instead?`
            : `Permanently remove "${deleteTarget?.planName}" from the plan catalog?`
        }
        confirmLabel={(deleteTarget?.activeAgenciesCount ?? 0) > 0 ? 'Archive Plan' : 'Delete Plan'}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteOrArchive()}
      />
    </div>
  );
}
