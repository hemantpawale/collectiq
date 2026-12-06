import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Compass, X } from 'lucide-react';
import { PAGE_TOUR_CONFIGS } from './tourConfigs';
import { useTour } from './TourProvider';

interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function SpotlightTour() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    activeTour,
    currentSteps,
    offerPromptPageKey,
    startPageTour,
    nextStep,
    prevStep,
    setStepIndex,
    skipPageTour,
    disableAllTours,
    dismissOfferPrompt,
  } = useTour();

  const [rect, setRect] = useState<HighlightRect | null>(null);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const tooltipRef = useRef<HTMLDivElement>(null);
  const step = activeTour ? currentSteps[activeTour.stepIndex] : null;

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Lock background scroll while spotlight tour is active
  useEffect(() => {
    if (!activeTour) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activeTour]);

  // Cross-route navigation if step specifies a route
  useEffect(() => {
    if (!activeTour || !step?.route) return;
    if (location.pathname !== step.route) {
      navigate(step.route);
    }
  }, [activeTour, step?.route, location.pathname, navigate]);

  const measureTarget = useCallback(() => {
    if (!step) {
      setRect(null);
      return;
    }
    if (step.placement === 'center' || step.target === 'body') {
      setRect(null);
      return;
    }
    const el = document.querySelector(step.target) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setRect(null);
      return;
    }
    setRect({
      top: Math.max(4, r.top - 5),
      left: Math.max(4, r.left - 5),
      width: r.width + 10,
      height: r.height + 10,
    });
  }, [step]);

  // Wait for target mount, auto-scroll sidebar or main element, and skip missing targets cleanly
  useEffect(() => {
    if (!activeTour || !step) {
      setRect(null);
      return;
    }

    if (step.placement === 'center' || step.target === 'body') {
      setRect(null);
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 8;

    const tryFind = () => {
      if (cancelled) return;
      const el = document.querySelector(step.target) as HTMLElement | null;
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) {
          el.scrollIntoView({
            block: 'center',
            inline: 'nearest',
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
          });
          setTimeout(() => {
            if (!cancelled) measureTarget();
          }, prefersReducedMotion ? 10 : 180);
          return;
        }
      }
      attempts += 1;
      if (attempts < maxAttempts) {
        setTimeout(tryFind, 100);
      } else {
        // Target not rendered for this layout/role — skip cleanly without breaking tour
        if (activeTour.stepIndex + 1 < currentSteps.length) {
          setStepIndex(activeTour.stepIndex + 1);
        } else {
          skipPageTour();
        }
      }
    };

    tryFind();

    return () => {
      cancelled = true;
    };
  }, [
    activeTour,
    step,
    currentSteps.length,
    prefersReducedMotion,
    measureTarget,
    setStepIndex,
    skipPageTour,
  ]);

  // Recompute spotlight on resize, scroll, and ResizeObserver
  useLayoutEffect(() => {
    if (!activeTour || !step || step.placement === 'center' || step.target === 'body') return;
    const el = document.querySelector(step.target) as HTMLElement | null;
    const ro = new ResizeObserver(() => measureTarget());
    ro.observe(document.body);
    if (el) ro.observe(el);

    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [activeTour, step, measureTarget]);

  // Keyboard navigation & focus trap
  useEffect(() => {
    if (!activeTour) return;
    tooltipRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skipPageTour();
      } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && (e.target as HTMLElement)?.tagName !== 'BUTTON')) {
        e.preventDefault();
        if (dontShowAgain) {
          void disableAllTours();
        } else {
          nextStep();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevStep();
      } else if (e.key === 'Tab' && tooltipRef.current) {
        const focusables = tooltipRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTour, dontShowAgain, disableAllTours, nextStep, prevStep, skipPageTour]);

  const handleSkip = () => {
    if (dontShowAgain) {
      void disableAllTours();
    } else {
      skipPageTour();
    }
  };

  // Non-blocking first-visit mini tour prompt
  if (!activeTour && offerPromptPageKey) {
    const pageTitle = PAGE_TOUR_CONFIGS[offerPromptPageKey]?.title || 'this page';
    return (
      <div
        role="region"
        aria-label="Page tour suggestion"
        className="fixed bottom-5 left-5 z-[85] w-[320px] max-w-[calc(100vw-2.5rem)] rounded-2xl border border-[#6366F1]/30 bg-white p-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#6366F1]/10 text-[#6366F1]">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">
                Take a quick tour of {pageTitle}?
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                30-second walkthrough of key controls.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss tour prompt"
            onClick={() => dismissOfferPrompt(true)}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void disableAllTours()}
            className="text-[11px] font-medium text-slate-400 hover:text-slate-600 underline"
          >
            Don&apos;t show again
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => dismissOfferPrompt(true)}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={() => startPageTour(offerPromptPageKey, { manual: true })}
              className="rounded-lg bg-[#6366F1] px-3 py-1 text-xs font-semibold text-white hover:bg-[#4F46E5]"
            >
              Start
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!activeTour || !step) return null;

  const isFirst = activeTour.stepIndex === 0;
  const isLast = activeTour.stepIndex === currentSteps.length - 1;
  const isCentered = !rect || step.placement === 'center';
  const transitionClass = prefersReducedMotion ? '' : 'transition-all duration-200 ease-out';

  const getTooltipStyle = (): React.CSSProperties => {
    if (isMobile) {
      return {};
    }
    if (isCentered || !rect) {
      return {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      };
    }

    const cardWidth = 360;
    const cardHeight = 250;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const placement = step.placement || 'bottom';

    let top = rect.top + rect.height + 14;
    let left = Math.min(Math.max(16, rect.left), vw - cardWidth - 16);

    if (placement === 'right') {
      left = Math.min(vw - cardWidth - 16, rect.left + rect.width + 14);
      top = Math.min(Math.max(16, rect.top), vh - cardHeight - 16);
    } else if (placement === 'left') {
      left = Math.max(16, rect.left - cardWidth - 14);
      top = Math.min(Math.max(16, rect.top), vh - cardHeight - 16);
    } else if (placement === 'top') {
      top = Math.max(16, rect.top - cardHeight - 14);
    } else if (top + cardHeight > vh - 16) {
      top = Math.max(16, rect.top - cardHeight - 14);
    }

    return { top, left };
  };

  return (
    <div
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="solvance-tour-title"
    >
      {/* Screen-reader live announcement */}
      <div className="sr-only" aria-live="polite">
        Step {activeTour.stepIndex + 1} of {currentSteps.length}: {step.title}
      </div>

      {/* Dim Overlay + Cut-out Spotlight */}
      {isCentered || !rect ? (
        <div
          className={`fixed inset-0 bg-slate-900/60 backdrop-blur-[1px] ${transitionClass}`}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <>
          <div
            className="fixed inset-0 bg-transparent"
            onClick={(e) => e.stopPropagation()}
          />
          <div
            className={`fixed rounded-xl ${
              step.isSidebarItem
                ? 'border-2 border-white ring-4 ring-[#6366F1]/60'
                : 'border-2 border-white ring-4 ring-[#6366F1]/50'
            } ${step.allowInteraction ? 'pointer-events-none' : 'pointer-events-auto'} ${transitionClass}`}
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
              boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.62)',
            }}
          />
        </>
      )}

      {/* White Tooltip Card with Purple Header */}
      <div
        ref={tooltipRef}
        tabIndex={-1}
        style={getTooltipStyle()}
        className={`${
          isMobile
            ? 'fixed inset-x-3 bottom-[calc(var(--nav-h)+22px+env(safe-area-inset-bottom))] w-auto max-h-[72vh] overflow-y-auto'
            : 'fixed w-[360px] max-w-[calc(100vw-2rem)]'
        } z-[95] rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none overflow-hidden ${transitionClass}`}
      >
        {/* Purple Header */}
        <div className="flex items-center justify-between bg-gradient-to-r from-[#6366F1] to-[#7C3AED] px-4 py-2.5 text-white">
          <span className="text-xs font-bold tracking-wide uppercase">
            Step {activeTour.stepIndex + 1} of {currentSteps.length}
          </span>
          <button
            type="button"
            aria-label="Close tour"
            onClick={handleSkip}
            className="rounded-md p-1 text-white/80 hover:bg-white/15 hover:text-white focus:outline-none focus:ring-2 focus:ring-white/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5">
          <h3
            id="solvance-tour-title"
            className="font-heading text-base font-bold text-slate-900"
          >
            {step.title}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
            {step.description}
          </p>

          <label className="mt-3.5 flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-500 select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-[#6366F1] focus:ring-[#6366F1]"
            />
            Don&apos;t show tours again
          </label>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-3">
          <button
            type="button"
            onClick={handleSkip}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 focus:outline-none focus:underline"
          >
            Skip Tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={prevStep}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#6366F1]/40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={nextStep}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#6366F1]/50"
            >
              {isFirst && activeTour.pageKey === 'dashboard' && step.target === 'body' ? (
                <>
                  Start Tour
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              ) : isLast ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Done
                </>
              ) : (
                <>
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
