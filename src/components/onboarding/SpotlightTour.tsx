import { useEffect, useState } from 'react';
import {
  CheckSquare,
  CreditCard,
  FileSpreadsheet,
  MapPin,
  PhoneCall,
  Sparkles,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { SafeUser } from '@/types';

interface TourStep {
  title: string;
  description: string;
  target: string | null;
  icon: LucideIcon;
  ctaLabel?: string;
}

export function SpotlightTour() {
  const user = useAuthStore((s) => s.user);
  const myPlan = useAuthStore((s) => s.myPlan);
  const tourOpen = useAuthStore((s) => s.tourOpen);
  const setTourOpen = useAuthStore((s) => s.setTourOpen);
  const setUser = useAuthStore((s) => s.setUser);

  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const isAgencyAdmin = user?.role === 'Agency Admin' || user?.role === 'Admin';
  const planName = myPlan?.planName || 'Starter';

  const steps: TourStep[] = isAgencyAdmin
    ? [
        {
          title: 'Welcome & Plan Overview',
          description: `Welcome to Solvance! Your agency workspace is ready under the ${planName} plan. Let's take a 30-second tour to get your team calling.`,
          target: null,
          icon: Sparkles,
          ctaLabel: 'Start Tour',
        },
        {
          title: 'Team & Employee Management',
          description:
            'View your agency staff, update their personal details, and check their Super Admin-assigned Softphone calling numbers.',
          target: 'my-employees',
          icon: Users,
        },
        {
          title: 'Upload / Add Borrower Portfolio',
          description:
            'Import your recovery accounts via CSV/Excel or add borrowers manually so your agents can start working immediately.',
          target: 'portfolio-settings',
          icon: FileSpreadsheet,
        },
        {
          title: 'Solvance Softphone',
          description:
            'Make direct live calls using your dedicated calling DID. Select your Microphone and Speaker, dial any number, and take quick in-call notes.',
          target: 'softphone-trigger',
          icon: PhoneCall,
        },
        {
          title: 'Call Logs, Recordings & Reports',
          description:
            'Review complete call history, listen to call audio recordings, and download individual voice files or Excel/CSV reports.',
          target: 'call-logs',
          icon: CreditCard,
        },
        {
          title: 'Field Work, Tasks & Payments',
          description:
            "Track agent follow-up tasks, field visits, and borrower payment collections end-to-end. You're all set!",
          target: 'field-work',
          icon: MapPin,
          ctaLabel: 'Got it',
        },
      ]
    : [
        {
          title: 'Your Assigned Accounts & Tasks',
          description:
            'Welcome to Solvance! View your assigned borrower accounts, daily follow-up tasks, and field visits right here.',
          target: 'tasks',
          icon: CheckSquare,
        },
        {
          title: 'Make Live Calls via Solvance Softphone',
          description:
            'Click here to open your Softphone. Your dedicated calling number is pre-configured—just pick your Microphone & Speaker, dial, and save quick in-call notes.',
          target: 'softphone-trigger',
          icon: PhoneCall,
        },
        {
          title: 'Your Call History, Recordings & Payments',
          description:
            "Review your own call logs, play back or download your call recordings, and log borrower payments anytime. You're ready to start!",
          target: 'call-logs',
          icon: CreditCard,
          ctaLabel: 'Got it',
        },
      ];

  const currentStep = steps[stepIdx] || steps[0];

  useEffect(() => {
    if (!tourOpen) {
      setStepIdx(0);
      setRect(null);
      return;
    }

    const updateRect = () => {
      if (!currentStep?.target) {
        setRect(null);
        return;
      }
      const el = document.querySelector(`[data-tour="${currentStep.target}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };

    updateRect();
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [tourOpen, stepIdx, currentStep?.target]);

  if (!tourOpen || !user || user.role === 'Super Admin') return null;

  const finishTour = async () => {
    setTourOpen(false);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/auth/onboarding-complete', {
        method: 'PATCH',
      });
      setUser(res.user);
    } catch {
      setUser({ ...user, hasCompletedOnboarding: true });
    }
  };

  const handleNext = () => {
    if (stepIdx < steps.length - 1) {
      setStepIdx((i) => i + 1);
    } else {
      void finishTour();
    }
  };

  const Icon = currentStep.icon;
  const isLast = stepIdx === steps.length - 1;

  // Compute floating card position safely inside viewport
  let cardStyle: React.CSSProperties = {
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  };

  if (rect) {
    const cardW = 360;
    const cardH = 250;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const preferRight = rect.right + 16 + cardW < vw;
    const left = preferRight
      ? rect.right + 16
      : Math.max(16, Math.min(vw - cardW - 16, rect.left - cardW - 16));
    const top = Math.max(16, Math.min(vh - cardH - 16, rect.top - 12));
    cardStyle = { top: `${top}px`, left: `${left}px` };
  }

  return (
    <div
      className="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      aria-label="Onboarding Tour"
    >
      {/* Dimmed backdrop when centered (Step 1) */}
      {!rect && (
        <div
          className="fixed inset-0"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}
          onClick={() => void finishTour()}
        />
      )}

      {/* Spotlight cutout around target element */}
      {rect && (
        <div
          className="pointer-events-none fixed rounded-xl border-2 border-white ring-4 ring-primary/60 transition-all duration-200"
          style={{
            top: Math.max(0, rect.top - 4),
            left: Math.max(0, rect.left - 4),
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.65)',
          }}
        />
      )}

      {/* Floating Popover Card */}
      <div
        className="fixed z-[75] w-[360px] max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl border border-border bg-bg-surface shadow-elevated"
        style={cardStyle}
      >
        <div className="flex items-center justify-between bg-gradient-to-r from-primary to-brand px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20">
              <Icon className="h-4 w-4" />
            </div>
            <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold">
              Step {stepIdx + 1} of {steps.length}
            </span>
          </div>
        </div>

        <div className="p-4">
          <h3 className="text-sm font-bold text-text">{currentStep.title}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
            {currentStep.description}
          </p>

          <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
            <button
              type="button"
              onClick={() => void finishTour()}
              className="text-xs font-medium text-text-muted hover:text-text"
            >
              Skip Tour
            </button>
            <Button size="sm" onClick={handleNext}>
              {currentStep.ctaLabel || (isLast ? 'Got it' : 'Next')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
