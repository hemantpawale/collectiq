import { motion } from 'framer-motion';
import { BarChart3, Home, PhoneCall, Plus, Users } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { triggerHaptic } from '@/hooks/useAppMode';

export interface MobileTab {
  key: string;
  label: string;
  path: string;
  matchPrefixes: string[];
  Icon: typeof Home;
}

export const MOBILE_TABS: MobileTab[] = [
  {
    key: 'home',
    label: 'Home',
    path: '/',
    matchPrefixes: ['/', '/dashboard/accounts'],
    Icon: Home,
  },
  {
    key: 'allocation',
    label: 'Allocation',
    path: '/allocations',
    matchPrefixes: ['/allocations'],
    Icon: Users,
  },
  {
    key: 'calls',
    label: 'Calls',
    path: '/smart-obd',
    matchPrefixes: ['/smart-obd', '/call-logs'],
    Icon: PhoneCall,
  },
  {
    key: 'reports',
    label: 'Reports',
    path: '/reports',
    matchPrefixes: ['/reports'],
    Icon: BarChart3,
  },
];

export function FloatingTabBar({
  quickOpen,
  onToggleQuick,
  reducedMotion,
}: {
  quickOpen: boolean;
  onToggleQuick: () => void;
  reducedMotion: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();

  const activeIndex = MOBILE_TABS.findIndex((tab) =>
    tab.matchPrefixes.some((p) =>
      p === '/' ? location.pathname === '/' : location.pathname.startsWith(p),
    ),
  );

  return (
    <div
      style={{
        bottom: 'calc(12px + env(safe-area-inset-bottom))',
      }}
      className="fixed inset-x-4 z-40 flex items-center gap-3 pointer-events-none"
    >
      {/* Floating Pill Nav (4 icon tabs) */}
      <nav
        aria-label="Primary"
        className="pointer-events-auto flex h-[var(--nav-h)] flex-1 items-center justify-around rounded-[var(--radius-pill)] border border-[var(--glass-border)] bg-[var(--glass-bg)] px-2 shadow-[var(--shadow-float)] backdrop-blur-[20px] backdrop-saturate-[180%] supports-[not(backdrop-filter:blur(1px))]:bg-bg-surface"
      >
        {MOBILE_TABS.map((tab, idx) => {
          const isActive = idx === activeIndex;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.key}
              type="button"
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                triggerHaptic();
                navigate(tab.path);
              }}
              className="relative flex h-12 flex-1 items-center justify-center rounded-full active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-tab-capsule"
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 420, damping: 28, mass: 0.75 }
                  }
                  className="absolute inset-x-1.5 inset-y-1 rounded-full bg-primary-soft"
                />
              )}
              <Icon
                strokeWidth={1.75}
                className={cn(
                  'relative z-10 h-6 w-6 transition-colors duration-150',
                  isActive ? 'text-primary' : 'text-text-secondary',
                )}
              />
            </button>
          );
        })}
      </nav>

      {/* Separate Circular "+" Quick Action Trigger */}
      <button
        type="button"
        aria-label={quickOpen ? 'Close quick actions' : 'Open quick actions'}
        aria-expanded={quickOpen}
        aria-controls="mobile-quick-actions"
        onClick={() => {
          triggerHaptic(12);
          onToggleQuick();
        }}
        className="pointer-events-auto flex h-[var(--nav-h)] w-[var(--nav-h)] shrink-0 items-center justify-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-bg)] text-primary shadow-[var(--shadow-float)] backdrop-blur-[20px] backdrop-saturate-[180%] transition-transform duration-150 active:scale-95 supports-[not(backdrop-filter:blur(1px))]:bg-bg-surface"
      >
        <motion.span
          animate={{ rotate: quickOpen ? 45 : 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.25, ease: 'easeOut' }}
          className="flex items-center justify-center"
        >
          <Plus className="h-7 w-7" strokeWidth={2} />
        </motion.span>
      </button>
    </div>
  );
}
