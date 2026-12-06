import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { apiFetch } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { TourProgressStatus, UserTourProgress } from '@/types';
import { PAGE_TOUR_CONFIGS, resolvePageKey, TourStep } from './tourConfigs';

interface ActiveTourState {
  pageKey: string;
  stepIndex: number;
  manual: boolean;
}

interface TourContextValue {
  currentPageKey: string;
  activeTour: ActiveTourState | null;
  currentSteps: TourStep[];
  toursDisabled: boolean;
  offerPromptPageKey: string | null;
  loaded: boolean;
  startPageTour: (pageKey?: string, options?: { manual?: boolean }) => void;
  nextStep: () => void;
  prevStep: () => void;
  setStepIndex: (idx: number) => void;
  skipPageTour: () => void;
  completePageTour: () => void;
  disableAllTours: () => Promise<void>;
  toggleToursDisabled: (disabled: boolean) => Promise<void>;
  resetAllTours: () => Promise<void>;
  dismissOfferPrompt: (skipPage?: boolean) => void;
}

const TourContext = createContext<TourContextValue | null>(null);

export function useTour() {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('useTour must be used within TourProvider');
  }
  return ctx;
}

export function TourProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const tourOpen = useAuthStore((s) => s.tourOpen);
  const setTourOpen = useAuthStore((s) => s.setTourOpen);

  const [progressMap, setProgressMap] = useState<Record<string, UserTourProgress>>({});
  const [toursDisabled, setToursDisabled] = useState<boolean>(Boolean(user?.toursDisabled));
  const [loaded, setLoaded] = useState(false);
  const [activeTour, setActiveTour] = useState<ActiveTourState | null>(null);
  const [offerPromptPageKey, setOfferPromptPageKey] = useState<string | null>(null);

  const currentPageKey = useMemo(() => resolvePageKey(location.pathname), [location.pathname]);

  const getFilteredSteps = useCallback(
    (pageKey: string): TourStep[] => {
      const config = PAGE_TOUR_CONFIGS[pageKey];
      if (!config) return [];
      const userRole = user?.role;
      return config.steps.filter((step) => {
        if (!step.roles || step.roles.length === 0) return true;
        return userRole ? step.roles.includes(userRole) : false;
      });
    },
    [user?.role],
  );

  // Load persisted tour progress from backend
  useEffect(() => {
    if (!token || !user || user.subscriptionStatus === 'pending') {
      setLoaded(false);
      return;
    }
    let cancelled = false;
    void apiFetch<{
      toursDisabled: boolean;
      hasCompletedOnboarding: boolean;
      progress: UserTourProgress[];
    }>('/tours/progress')
      .then((res) => {
        if (cancelled) return;
        const map: Record<string, UserTourProgress> = {};
        for (const item of res.progress || []) {
          map[item.pageKey] = item;
        }
        setProgressMap(map);
        setToursDisabled(Boolean(res.toursDisabled));
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, user?.id, user?.subscriptionStatus]);

  const persistProgress = useCallback(
    async (
      pageKey: string,
      status: TourProgressStatus,
      lastStep = 0,
      extraToursDisabled?: boolean,
    ) => {
      const now = new Date().toISOString();
      setProgressMap((prev) => ({
        ...prev,
        [pageKey]: {
          id: prev[pageKey]?.id || `local-${pageKey}`,
          userId: user?.id || '',
          pageKey,
          status,
          lastStep,
          updatedAt: now,
        },
      }));
      if (typeof extraToursDisabled === 'boolean') {
        setToursDisabled(extraToursDisabled);
        if (user) {
          setUser({ ...user, toursDisabled: extraToursDisabled });
        }
      }
      if (pageKey === 'dashboard' && status !== 'pending' && user && !user.hasCompletedOnboarding) {
        setUser({ ...user, hasCompletedOnboarding: true });
      }
      try {
        await apiFetch('/tours/progress', {
          method: 'POST',
          body: JSON.stringify({
            pageKey,
            status,
            lastStep,
            toursDisabled: extraToursDisabled,
          }),
        });
      } catch {
        // non-blocking
      }
    },
    [user, setUser],
  );

  const startPageTour = useCallback(
    (pageKey?: string, options?: { manual?: boolean }) => {
      const key = pageKey || currentPageKey;
      const steps = getFilteredSteps(key);
      if (steps.length === 0) return;
      setOfferPromptPageKey(null);
      setTourOpen(false);
      setActiveTour({
        pageKey: key,
        stepIndex: 0,
        manual: Boolean(options?.manual),
      });
    },
    [currentPageKey, getFilteredSteps, setTourOpen],
  );

  // Trigger auto-start for Dashboard welcome tour or first-visit offer prompt on other pages
  useEffect(() => {
    if (!loaded || !user || user.role === 'Super Admin' || user.subscriptionStatus === 'pending') {
      return;
    }

    if (tourOpen) {
      startPageTour(currentPageKey, { manual: true });
      return;
    }

    if (toursDisabled || activeTour) return;

    const config = PAGE_TOUR_CONFIGS[currentPageKey];
    if (!config) {
      setOfferPromptPageKey(null);
      return;
    }
    const existing = progressMap[currentPageKey];
    if (existing && (existing.status === 'completed' || existing.status === 'skipped')) {
      setOfferPromptPageKey(null);
      return;
    }

    if (currentPageKey === 'dashboard' && !user.hasCompletedOnboarding) {
      const steps = getFilteredSteps('dashboard');
      if (steps.length > 0) {
        setActiveTour({ pageKey: 'dashboard', stepIndex: 0, manual: false });
      }
      return;
    }

    if (currentPageKey !== 'dashboard') {
      const steps = getFilteredSteps(currentPageKey);
      if (steps.length > 0) {
        setOfferPromptPageKey(currentPageKey);
      }
    }
  }, [
    loaded,
    user,
    tourOpen,
    toursDisabled,
    activeTour,
    currentPageKey,
    progressMap,
    getFilteredSteps,
    startPageTour,
  ]);

  const currentSteps = useMemo(
    () => (activeTour ? getFilteredSteps(activeTour.pageKey) : []),
    [activeTour, getFilteredSteps],
  );

  const completePageTour = useCallback(() => {
    if (!activeTour) return;
    const key = activeTour.pageKey;
    const lastIdx = Math.max(0, currentSteps.length - 1);
    setActiveTour(null);
    void persistProgress(key, 'completed', lastIdx);
  }, [activeTour, currentSteps.length, persistProgress]);

  const skipPageTour = useCallback(() => {
    if (!activeTour) return;
    const key = activeTour.pageKey;
    const idx = activeTour.stepIndex;
    setActiveTour(null);
    void persistProgress(key, 'skipped', idx);
  }, [activeTour, persistProgress]);

  const nextStep = useCallback(() => {
    if (!activeTour) return;
    if (activeTour.stepIndex + 1 >= currentSteps.length) {
      completePageTour();
      return;
    }
    const nextIdx = activeTour.stepIndex + 1;
    setActiveTour({ ...activeTour, stepIndex: nextIdx });
    void persistProgress(activeTour.pageKey, 'pending', nextIdx);
  }, [activeTour, currentSteps.length, completePageTour, persistProgress]);

  const prevStep = useCallback(() => {
    if (!activeTour) return;
    const prevIdx = Math.max(0, activeTour.stepIndex - 1);
    setActiveTour({ ...activeTour, stepIndex: prevIdx });
  }, [activeTour]);

  const setStepIndex = useCallback((idx: number) => {
    setActiveTour((prev) => (prev ? { ...prev, stepIndex: idx } : prev));
  }, []);

  const disableAllTours = useCallback(async () => {
    const key = activeTour?.pageKey || offerPromptPageKey || currentPageKey;
    setActiveTour(null);
    setOfferPromptPageKey(null);
    await persistProgress(key, 'skipped', activeTour?.stepIndex || 0, true);
  }, [activeTour, offerPromptPageKey, currentPageKey, persistProgress]);

  const toggleToursDisabled = useCallback(
    async (disabled: boolean) => {
      await persistProgress('global', 'pending', 0, disabled);
      if (disabled) {
        setActiveTour(null);
        setOfferPromptPageKey(null);
      }
    },
    [persistProgress],
  );

  const resetAllTours = useCallback(async () => {
    setActiveTour(null);
    setOfferPromptPageKey(null);
    try {
      await apiFetch('/tours/reset', { method: 'POST' });
    } catch {
      // ignore
    }
    setProgressMap({});
    setToursDisabled(false);
    if (user) {
      setUser({ ...user, toursDisabled: false, hasCompletedOnboarding: false });
    }
    const steps = getFilteredSteps(currentPageKey);
    if (steps.length > 0) {
      setActiveTour({ pageKey: currentPageKey, stepIndex: 0, manual: true });
    }
  }, [user, setUser, currentPageKey, getFilteredSteps]);

  const dismissOfferPrompt = useCallback(
    (skipPage = true) => {
      const key = offerPromptPageKey;
      setOfferPromptPageKey(null);
      if (skipPage && key) {
        void persistProgress(key, 'skipped', 0);
      }
    },
    [offerPromptPageKey, persistProgress],
  );

  const value: TourContextValue = {
    currentPageKey,
    activeTour,
    currentSteps,
    toursDisabled,
    offerPromptPageKey,
    loaded,
    startPageTour,
    nextStep,
    prevStep,
    setStepIndex,
    skipPageTour,
    completePageTour,
    disableAllTours,
    toggleToursDisabled,
    resetAllTours,
    dismissOfferPrompt,
  };

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}
