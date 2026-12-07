import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { triggerHaptic, useAppMode } from '@/hooks/useAppMode';
import { useUIStore } from '@/store/useUIStore';
import { AddToHomePrompt } from './AddToHomePrompt';
import { FloatingTabBar } from './FloatingTabBar';
import { MobileHeader } from './MobileHeader';
import { QuickActionSheet } from './QuickActionSheet';

export function MobileShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { prefersReducedMotion } = useAppMode();
  const accountDetailOpen = useUIStore((s) => s.accountDetailOpen);
  const [quickOpen, setQuickOpen] = useState(false);

  // Pull-to-refresh state
  const touchStartY = useRef<number | null>(null);
  const [pullDist, setPullDist] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  // Per-tab scroll position memory
  const scrollMapRef = useRef<Record<string, number>>({});
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    const prev = prevPathRef.current;
    if (prev !== location.pathname) {
      scrollMapRef.current[prev] = window.scrollY;
      prevPathRef.current = location.pathname;
      const saved = scrollMapRef.current[location.pathname] ?? 0;
      requestAnimationFrame(() => window.scrollTo(0, saved));
    }
  }, [location.pathname]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 2 && !quickOpen) {
      touchStartY.current = e.touches[0].clientY;
    } else {
      touchStartY.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const delta = e.touches[0].clientY - touchStartY.current;
    if (delta > 0 && window.scrollY <= 2) {
      setPullDist(Math.min(72, delta * 0.45));
    }
  };

  const handleTouchEnd = () => {
    if (pullDist >= 56 && !refreshing) {
      triggerHaptic(15);
      setRefreshing(true);
      window.dispatchEvent(new CustomEvent('solvance:refresh'));
      setTimeout(() => {
        setRefreshing(false);
        setPullDist(0);
      }, 650);
    } else {
      setPullDist(0);
    }
    touchStartY.current = null;
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-[var(--bg-page)] text-text"
    >
      <MobileHeader />

      {/* Pull-to-refresh indicator */}
      {(pullDist > 12 || refreshing) && (
        <div
          style={{ height: refreshing ? 40 : pullDist * 0.55 }}
          className="flex items-center justify-center overflow-hidden text-xs font-medium text-primary transition-all"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
        </div>
      )}

      <main
        style={{
          paddingBottom: 'calc(var(--nav-h) + env(safe-area-inset-bottom) + 28px)',
        }}
        className="min-w-0 flex-1 overflow-x-hidden px-4 pt-3"
      >
        <AddToHomePrompt />

        <motion.div
          key={location.pathname}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
          className={accountDetailOpen ? 'hidden' : 'space-y-4'}
        >
          {children}
        </motion.div>

        <div id="solvance-main-detail-slot" />
      </main>

      {!accountDetailOpen && (
        <>
          <QuickActionSheet
            open={quickOpen}
            onClose={() => setQuickOpen(false)}
            reducedMotion={prefersReducedMotion}
          />
          <FloatingTabBar
            quickOpen={quickOpen}
            onToggleQuick={() => setQuickOpen((v) => !v)}
            reducedMotion={prefersReducedMotion}
          />
        </>
      )}
    </div>
  );
}
