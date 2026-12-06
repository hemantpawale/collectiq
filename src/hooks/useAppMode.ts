import { useEffect, useState } from 'react';

export function useAppMode() {
  const [isMobileApp, setIsMobileApp] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false,
  );
  const [isTablet, setIsTablet] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px) and (max-width: 1024px)').matches
      : false,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    const mqMobile = window.matchMedia('(max-width: 767px)');
    const mqTablet = window.matchMedia('(min-width: 768px) and (max-width: 1024px)');
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const sync = () => {
      setIsMobileApp(mqMobile.matches);
      setIsTablet(mqTablet.matches);
      setPrefersReducedMotion(mqMotion.matches);
      document.body.classList.toggle('app-mode', mqMobile.matches);
    };

    sync();
    mqMobile.addEventListener('change', sync);
    mqTablet.addEventListener('change', sync);
    mqMotion.addEventListener('change', sync);

    return () => {
      mqMobile.removeEventListener('change', sync);
      mqTablet.removeEventListener('change', sync);
      mqMotion.removeEventListener('change', sync);
      document.body.classList.remove('app-mode');
    };
  }, []);

  return { isMobileApp, isTablet, prefersReducedMotion };
}

export function triggerHaptic(ms = 10) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported environments
  }
}
