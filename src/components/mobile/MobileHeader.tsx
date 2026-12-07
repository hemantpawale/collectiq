import { useState } from 'react';
import { Bell, ChevronLeft, Phone } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/useAuthStore';
import { useRealtimeStore } from '@/store/useRealtimeStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { apiFetch } from '@/services/api';
import { NotificationItem } from '@/types';
import { formatTimeAgo, cn } from '@/lib/utils';
import { triggerHaptic } from '@/hooks/useAppMode';
import { MobileBottomSheet } from './BottomSheet';

const ROOT_TITLES: Record<string, string> = {
  '/': 'Home',
  '/allocations': 'Allocation',
  '/smart-obd': 'Calls',
  '/call-logs': 'Call Logs',
  '/reports': 'Reports',
  '/more': 'More',
  '/analysis': 'Analysis',
  '/search-ac': 'Search AC',
  '/search-cr': 'Search CR',
  '/field-work': 'Field Work',
  '/tasks': 'Tasks',
  '/payments': 'Payments',
  '/supervisor-board': 'Supervisor Board',
  '/history': 'History',
  '/my-employees': 'My Employees',
  '/voice-credits': 'Voice Credits',
  '/telephony-settings': 'Telephony',
  '/portfolio-settings': 'Portfolio Settings',
};

const ROOT_TAB_PATHS = new Set(['/', '/allocations', '/smart-obd', '/reports']);

export function MobileHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const badgeCounts = useRealtimeStore((s) => s.badgeCounts);
  const setBadgeCounts = useRealtimeStore((s) => s.setBadgeCounts);
  const sipStatus = useTelephonyStore((s) => s.sipStatus);
  const setSoftphoneOpen = useTelephonyStore((s) => s.setSoftphoneOpen);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const isRootTab = ROOT_TAB_PATHS.has(location.pathname);
  const title =
    ROOT_TITLES[location.pathname] ||
    (location.pathname.startsWith('/portfolio-settings') ? 'Portfolio Settings' : 'Solvance');

  const openNotifications = async () => {
    triggerHaptic();
    setNotifOpen(true);
    try {
      const res = await apiFetch<{
        notifications: NotificationItem[];
        badgeCounts: typeof badgeCounts;
      }>('/topbar/panels');
      setNotifications(res.notifications || []);
      setBadgeCounts(res.badgeCounts);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <header
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
        className="sticky top-0 z-30 border-b border-border/60 bg-[var(--glass-bg)] backdrop-blur-[20px] backdrop-saturate-[180%] supports-[not(backdrop-filter:blur(1px))]:bg-bg-surface"
      >
        <div className="flex h-12 items-center justify-between gap-2 px-4">
          <div className="flex w-10 shrink-0 items-center justify-start">
            {!isRootTab && (
              <button
                type="button"
                aria-label="Go back"
                onClick={() => {
                  triggerHaptic();
                  navigate(-1);
                }}
                className="flex h-10 w-10 -ml-2 items-center justify-center rounded-full text-primary active:scale-95"
              >
                <ChevronLeft className="h-6 w-6" strokeWidth={2} />
              </button>
            )}
          </div>

          <h1 className="min-w-0 flex-1 truncate text-center text-[16px] font-semibold tracking-tight text-text">
            {title}
          </h1>

          <div className="flex shrink-0 items-center justify-end gap-1">
            <button
              type="button"
              aria-label="Open Softphone"
              onClick={() => {
                triggerHaptic();
                setSoftphoneOpen(true);
              }}
              className="relative flex h-10 items-center gap-1.5 rounded-full bg-[#0B2A2F] px-2.5 text-xs font-semibold text-white active:scale-95"
            >
              <Phone className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Call</span>
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  sipStatus === 'registered'
                    ? 'bg-[var(--ptp)]'
                    : sipStatus === 'error'
                      ? 'bg-red-400'
                      : 'bg-amber-400',
                )}
              />
            </button>
            <button
              type="button"
              aria-label="Notifications"
              onClick={() => void openNotifications()}
              className="relative flex h-11 w-11 items-center justify-center rounded-full text-text active:scale-95"
            >
              <Bell className="h-5 w-5" strokeWidth={1.75} />
              {badgeCounts.notifications > 0 && (
                <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-danger ring-2 ring-bg-surface" />
              )}
            </button>
            <button
              type="button"
              aria-label="Open More & Settings"
              onClick={() => {
                triggerHaptic();
                navigate('/more');
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white active:scale-95"
            >
              {user?.avatarInitials || 'SA'}
            </button>
          </div>
        </div>
      </header>

      <MobileBottomSheet
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notifications"
      >
        <div className="space-y-2 pb-4">
          {notifications.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-muted">
              You&apos;re all caught up — no notifications.
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={cn(
                  'rounded-2xl border p-3.5 text-sm',
                  n.read ? 'border-border bg-bg/50 opacity-75' : 'border-primary/30 bg-primary-soft/40',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-text">{n.title}</p>
                  <span className="shrink-0 text-[11px] text-text-muted">
                    {formatTimeAgo(n.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-text-secondary">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </MobileBottomSheet>
    </>
  );
}
