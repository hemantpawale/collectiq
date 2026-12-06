import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  Check,
  CreditCard,
  Loader2,
  LogOut,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Badge, Button, Card } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { BillingCycle, MyPlanSummary, SubscriptionPlan } from '@/types';

interface PlansApiResponse {
  plans: SubscriptionPlan[];
  razorpayEnabled: boolean;
  razorpayKeyId: string | null;
}

interface SelectPlanResponse {
  message: string;
  subscriptionStatus: 'active';
  plan: MyPlanSummary;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function SelectPlanPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const setMyPlan = useAuthStore((s) => s.setMyPlan);
  const setTourOpen = useAuthStore((s) => s.setTourOpen);
  const logout = useAuthStore((s) => s.logout);
  const addToast = useUIStore((s) => s.addToast);

  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [contactSalesOpen, setContactSalesOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<PlansApiResponse>('/plans');
      setPlans(data.plans || []);
      setRazorpayEnabled(Boolean(data.razorpayEnabled));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load subscription plans');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPlans();
  }, [fetchPlans]);

  const renewalDatePreview = useMemo(() => {
    const days = billingCycle === 'annual' ? 365 : 30;
    return new Date(Date.now() + days * 86400000).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [billingCycle]);

  const getPlanPrice = (plan: SubscriptionPlan): number => {
    if (plan.isCustom) return 0;
    if (billingCycle === 'annual') {
      return plan.annualPrice ?? Math.round(plan.monthlyPrice * 12 * 0.8);
    }
    return plan.monthlyPrice;
  };

  const handleChooseCard = (plan: SubscriptionPlan) => {
    if (plan.isCustom) {
      setSelectedPlan(plan);
      setContactSalesOpen(true);
      return;
    }
    setSelectedPlan(plan);
    setSubmitError(null);
    setConfirmOpen(true);
  };

  const activatePlan = async () => {
    if (!selectedPlan || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      let paymentFields: {
        razorpayPaymentId?: string;
        razorpayOrderId?: string;
        razorpaySignature?: string;
      } = {};

      if (razorpayEnabled) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Unable to load Razorpay checkout. Please try again.');
        }
        const orderRes = await apiFetch<{
          demoMode: boolean;
          orderId: string | null;
          amount: number;
          currency: string;
          keyId: string;
        }>('/subscription/razorpay-order', {
          method: 'POST',
          body: JSON.stringify({ planId: selectedPlan.id, billingCycle }),
        });

        if (!orderRes.demoMode && orderRes.orderId) {
          paymentFields = await new Promise((resolve, reject) => {
            const rzp = new window.Razorpay!({
              key: orderRes.keyId,
              amount: orderRes.amount,
              currency: orderRes.currency,
              name: 'Solvance',
              description: `${selectedPlan.planName} (${billingCycle})`,
              order_id: orderRes.orderId,
              prefill: {
                name: user?.name || '',
                email: user?.email || '',
              },
              handler: (response: Record<string, string>) => {
                resolve({
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpayOrderId: response.razorpay_order_id,
                  razorpaySignature: response.razorpay_signature,
                });
              },
              modal: {
                ondismiss: () => reject(new Error('Payment cancelled by user')),
              },
            });
            rzp.open();
          });
        }
      }

      const res = await apiFetch<SelectPlanResponse>('/subscription/select', {
        method: 'POST',
        body: JSON.stringify({
          planId: selectedPlan.id,
          billingCycle,
          ...paymentFields,
        }),
      });

      if (user) {
        setUser({
          ...user,
          subscriptionStatus: 'active',
          hasCompletedOnboarding: false,
        });
      }
      if (res.plan) {
        setMyPlan(res.plan);
      }
      setConfirmOpen(false);
      setTourOpen(true);
      addToast({
        title: `${selectedPlan.planName} plan activated!`,
        description: 'Your agency workspace is ready.',
        variant: 'success',
      });
      navigate('/', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to activate subscription plan.';
      setSubmitError(msg);
      addToast({
        title: 'Plan activation failed',
        description: msg,
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-border bg-surface px-4 py-3.5 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#F97316] to-[#6366F1] text-white font-bold text-lg shadow-sm">
              S
            </div>
            <div>
              <div className="font-heading text-base font-bold tracking-tight text-navy">
                Solvance
              </div>
              <div className="text-[11px] font-medium text-text-muted">
                Smart Recovery Platform
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <span className="hidden text-xs text-text-secondary sm:inline">
                Signed in as <strong className="text-text">{user.name}</strong>
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                logout();
                navigate('/login', { replace: true });
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8 sm:py-12">
        <div className="mx-auto max-w-2xl text-center">
          <Badge variant="primary" className="mb-3">
            <Sparkles className="mr-1 h-3 w-3" />
            Workspace Setup • Step 1 of 1
          </Badge>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-navy sm:text-4xl">
            Choose the plan for your agency
          </h1>
          <p className="mt-2.5 text-sm text-text-secondary sm:text-base">
            Select a plan to activate your Solvance recovery workspace, seats, and calling DIDs. You can upgrade anytime from Settings.
          </p>

          {/* Monthly / Yearly Toggle */}
          <div className="mt-6 inline-flex items-center gap-1 rounded-full border border-border bg-surface p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                billingCycle === 'monthly'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-all focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                billingCycle === 'annual'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text-secondary hover:text-text'
              }`}
            >
              Yearly
              <span className="rounded-full bg-[#F97316] px-2 py-0.5 text-[10px] font-bold text-white">
                Save 20%
              </span>
            </button>
          </div>
        </div>

        {/* Plans Grid */}
        {loading ? (
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-96 animate-pulse rounded-card border border-border bg-surface p-6"
              />
            ))}
          </div>
        ) : loadError ? (
          <Card className="mx-auto mt-10 max-w-md p-6 text-center">
            <p className="text-sm font-medium text-danger">{loadError}</p>
            <Button variant="primary" size="sm" className="mt-4" onClick={fetchPlans}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </Card>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => {
              const isRecommended = Boolean(plan.recommended);
              const price = getPlanPrice(plan);
              return (
                <Card
                  key={plan.id}
                  className={`relative flex flex-col justify-between p-6 transition-all ${
                    isRecommended
                      ? 'border-2 border-primary shadow-md ring-4 ring-primary/10'
                      : 'border border-border hover:border-primary/40 hover:shadow-sm'
                  }`}
                >
                  {isRecommended && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#F97316] to-[#6366F1] px-3 py-0.5 text-[11px] font-bold text-white shadow-sm">
                        Recommended
                      </span>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="font-heading text-lg font-bold text-navy">
                        {plan.planName}
                      </h2>
                      <Badge variant={isRecommended ? 'primary' : 'neutral'}>
                        {plan.isCustom ? 'Custom' : `${plan.maxEmployeeSeats} seats`}
                      </Badge>
                    </div>
                    {plan.description && (
                      <p className="mt-1.5 min-h-[36px] text-xs leading-relaxed text-text-secondary">
                        {plan.description}
                      </p>
                    )}

                    <div className="mt-5 border-b border-border pb-5">
                      {plan.isCustom ? (
                        <div>
                          <span className="font-heading text-2xl font-bold text-navy">
                            Custom
                          </span>
                          <span className="ml-1.5 text-xs text-text-muted">
                            tailored pricing
                          </span>
                        </div>
                      ) : (
                        <div>
                          <span className="font-heading text-3xl font-bold text-navy">
                            {formatInr(price)}
                          </span>
                          <span className="ml-1 text-xs font-medium text-text-muted">
                            /{billingCycle === 'annual' ? 'year' : 'month'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 space-y-2.5 text-xs text-text-secondary">
                      <div className="flex items-center gap-2 font-medium text-text">
                        <Users className="h-3.5 w-3.5 shrink-0 text-primary" />
                        <span>
                          {plan.isCustom
                            ? 'Unlimited / custom agent seats'
                            : `Up to ${plan.maxEmployeeSeats} agent seats`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                        <span>
                          {plan.includedCallingDids} DIDs • {formatInr(plan.includedVoiceCredits)} voice credits
                        </span>
                      </div>
                      <ul className="mt-3 space-y-2 pt-1">
                        {(plan.featuresJson || []).map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="mt-6 pt-2">
                    <Button
                      variant={isRecommended ? 'primary' : 'outline'}
                      className="w-full justify-center"
                      onClick={() => handleChooseCard(plan)}
                    >
                      {plan.isCustom ? 'Contact sales' : 'Select plan'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {/* Confirmation Modal */}
      {confirmOpen && selectedPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Subscription Plan"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-heading text-base font-bold text-navy">
                Confirm Subscription Plan
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => !submitting && setConfirmOpen(false)}
                className="rounded-md p-1 text-text-muted hover:bg-bg-muted hover:text-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-border bg-bg p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Plan</span>
                <span className="font-heading text-sm font-bold text-navy">
                  {selectedPlan.planName} ({billingCycle === 'annual' ? 'Yearly' : 'Monthly'})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Included Seats</span>
                <span className="text-sm font-semibold text-text">
                  {selectedPlan.maxEmployeeSeats} seats
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-muted">Price</span>
                <span className="text-sm font-bold text-primary">
                  {formatInr(getPlanPrice(selectedPlan))}
                  <span className="text-xs font-normal text-text-muted">
                    /{billingCycle === 'annual' ? 'year' : 'month'}
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-text-muted">
                  <Calendar className="h-3.5 w-3.5" />
                  Next Renewal Date
                </span>
                <span className="text-xs font-semibold text-text">{renewalDatePreview}</span>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-primary-soft/60 p-3 text-xs text-primary-fg">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                {razorpayEnabled
                  ? 'You will complete payment securely via Razorpay Test Checkout before activation.'
                  : 'Demo activation mode: Your plan will be activated immediately with zero upfront charge.'}
              </span>
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
              >
                <span>{submitError}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={activatePlan}
                  disabled={submitting}
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </Button>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                variant="outline"
                onClick={() => setConfirmOpen(false)}
                disabled={submitting}
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={activatePlan}
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Activating...
                  </>
                ) : (
                  <>
                    <CreditCard className="h-3.5 w-3.5" />
                    Confirm & Activate
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Contact Sales Modal for Enterprise */}
      {contactSalesOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Enterprise Plan — Contact Sales"
        >
          <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-heading text-base font-bold text-navy">
                Enterprise Plan — Contact Sales
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setContactSalesOpen(false)}
                className="rounded-md p-1 text-text-muted hover:bg-bg-muted hover:text-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 text-sm text-text-secondary">
              <p>
                Need custom seat pools, dedicated SIP trunks, or custom API SLAs? Our enterprise onboarding team will configure a tailored Solvance deployment for your agency.
              </p>
              <div className="rounded-xl border border-border bg-bg p-4 space-y-1.5 text-xs">
                <div>
                  <strong className="text-text">Email:</strong> enterprise@solvance.in
                </div>
                <div>
                  <strong className="text-text">Phone:</strong> +91 80 4568 9000
                </div>
              </div>
              <div className="flex justify-end">
                <Button variant="primary" onClick={() => setContactSalesOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
