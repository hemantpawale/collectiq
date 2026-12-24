import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  Compass,
  Crown,
  HelpCircle,
  LogOut,
  Menu,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  RotateCcw,
  ScreenShare,
  Search,
} from 'lucide-react';
import { useTour } from '@/components/onboarding/TourProvider';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { useRealtimeStore } from '@/store/useRealtimeStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { apiFetch } from '@/services/api';
import {
  ActiveCallItem,
  AgentStatus,
  BadgeCounts,
  CallbackReminder,
  DeviceItem,
  NotificationItem,
  ScreenShareItem,
} from '@/types';
import { cn, formatTimeAgo } from '@/lib/utils';
import { Badge } from '@/components/ui/Primitives';

const STATUS_DOT: Record<string, string> = {
  Available: 'bg-[var(--ptp)]',
  'On Call': 'bg-danger animate-pulse',
  'Wrap-up': 'bg-info',
  Break: 'bg-warning',
  Offline: 'bg-text-muted',
};

type PanelKey = 'calls' | 'devices' | 'screenShare' | 'notifications' | null;

interface PanelsPayload {
  notifications: NotificationItem[];
  activeCalls: ActiveCallItem[];
  devices: DeviceItem[];
  screenShares: ScreenShareItem[];
  badgeCounts: BadgeCounts;
}

export function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const headerRef = useRef<HTMLElement>(null);
  const { user, updateStatus, logout } = useAuthStore();
  const {
    currentPageKey,
    toursDisabled,
    startPageTour,
    resetAllTours,
    toggleToursDisabled,
  } = useTour();
  const {
    sidebarCollapsed,
    toggleSidebar,
    setMobileDrawerOpen,
    setCommandPaletteOpen,
    addToast,
  } = useUIStore();
  const { badgeCounts, setBadgeCounts } = useRealtimeStore();
  const { callStatusOverride, walletBalanceInr, lowWalletWarningInr, sipStatus, setSoftphoneOpen } =
    useTelephonyStore();
  const displayStatus = callStatusOverride || user?.status || 'Available';
  const lowBalance = walletBalanceInr <= lowWalletWarningInr;

  const [statusOpen, setStatusOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<PanelKey>(null);
  const [panelsData, setPanelsData] = useState<PanelsPayload | null>(null);
  const [sharingScreenId, setSharingScreenId] = useState<string | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [myReminders, setMyReminders] = useState<CallbackReminder[]>([]);
  const [micTestResult, setMicTestResult] = useState<string | null>(null);
  const isEmployeeUser = user?.role === 'Employee' || user?.role === 'Agent' || user?.role === 'FOS';

  const closeAllMenus = () => {
    setStatusOpen(false);
    setProfileOpen(false);
    setActivePanel(null);
  };

  useEffect(() => {
    closeAllMenus();
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAllMenus();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        closeAllMenus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const openPanel = async (key: Exclude<PanelKey, null>) => {
    setStatusOpen(false);
    setProfileOpen(false);
    if (activePanel === key) {
      setActivePanel(null);
      return;
    }
    setActivePanel(key);
    try {
      const res = await apiFetch<PanelsPayload>('/topbar/panels');
      setPanelsData(res);
      setBadgeCounts(res.badgeCounts);
      if (key === 'notifications' && isEmployeeUser) {
        const remRes = await apiFetch<{ reminders: CallbackReminder[] }>('/reminders/my').catch(() => ({
          reminders: [],
        }));
        setMyReminders(remRes.reminders);
      }
    } catch {
      // ignore transient error
    }
  };

  const runPcDeviceTest = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicTestResult('Browser audio API unavailable');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const trackLabel = stream.getAudioTracks()[0]?.label || 'Default Microphone';
      stream.getTracks().forEach((t) => t.stop());
      setMicTestResult(`Mic ready: ${trackLabel} • SIP: ${sipStatus}`);
    } catch {
      setMicTestResult('Microphone permission denied');
    }
  };

  const markNotificationRead = async (id: string) => {
    const res = await apiFetch<{ notifications: NotificationItem[]; badgeCounts: BadgeCounts }>(
      `/topbar/notifications/${id}/read`,
      { method: 'PATCH' },
    );
    setPanelsData((prev) => (prev ? { ...prev, notifications: res.notifications } : prev));
    setBadgeCounts(res.badgeCounts);
  };

  const markAllRead = async () => {
    const res = await apiFetch<{ notifications: NotificationItem[]; badgeCounts: BadgeCounts }>(
      '/topbar/notifications/read-all',
      { method: 'POST' },
    );
    setPanelsData((prev) => (prev ? { ...prev, notifications: res.notifications } : prev));
    setBadgeCounts(res.badgeCounts);
    addToast({ title: 'All notifications marked read', variant: 'success' });
  };

  const stopScreenShare = async (shareId?: string) => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    const idToRemove = shareId || sharingScreenId;
    setSharingScreenId(null);
    if (idToRemove) {
      await apiFetch(`/topbar/screen-share/${encodeURIComponent(idToRemove)}`, { method: 'DELETE' }).catch(
        () => undefined,
      );
    }
    const res = await apiFetch<PanelsPayload>('/topbar/panels').catch(() => null);
    if (res) {
      setPanelsData(res);
      setBadgeCounts(res.badgeCounts);
    }
  };

  const startScreenShare = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      addToast({ title: 'Screen sharing not supported in this browser', variant: 'error' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      const created = await apiFetch<{ screenShare: ScreenShareItem }>('/topbar/screen-share/start', {
        method: 'POST',
        body: JSON.stringify({ accountNumber: 'Live Session' }),
      });
      setSharingScreenId(created.screenShare.id);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        void stopScreenShare(created.screenShare.id);
      });
      const res = await apiFetch<PanelsPayload>('/topbar/panels').catch(() => null);
      if (res) {
        setPanelsData(res);
        setBadgeCounts(res.badgeCounts);
      }
      addToast({ title: 'Screen sharing started', variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Screen share cancelled',
        description: err instanceof Error ? err.message : undefined,
        variant: 'default',
      });
    }
  };

  const handleStatusChange = async (next: AgentStatus) => {
    setStatusOpen(false);
    try {
      await apiFetch('/auth/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      updateStatus(next);
      addToast({ title: `Status changed to ${next}`, variant: 'success' });
    } catch {
      updateStatus(next);
    }
  };

  const badgeIcons: { key: Exclude<PanelKey, null>; label: string; count: number; Icon: typeof Phone }[] = [
    { key: 'calls', label: 'Active calls', count: badgeCounts.calls, Icon: Phone },
    { key: 'devices', label: 'Connected devices', count: badgeCounts.devices, Icon: Monitor },
    { key: 'screenShare', label: 'Screen shares', count: badgeCounts.screenShare, Icon: ScreenShare },
    { key: 'notifications', label: 'Notifications', count: badgeCounts.notifications, Icon: Bell },
  ];

  const myPlan = useAuthStore((s) => s.myPlan);
  const isAgencyAdmin = user?.role === 'Agency Admin' || user?.role === 'Admin';

  return (
    <header ref={headerRef} className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border bg-topbar px-3 sm:px-4 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label="Open navigation drawer"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-topbar-icon hover:bg-bg-muted md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-control text-topbar-icon hover:bg-bg-muted md:flex"
        >
          {sidebarCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
        </button>

        <button
          type="button"
          data-tour="search-trigger"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open global search"
          className="flex min-h-[40px] w-full max-w-[130px] flex-1 items-center justify-between gap-2 rounded-control border border-border bg-bg-surface px-2.5 text-xs text-text-muted transition-colors duration-150 ease-in-out hover:border-border-strong sm:max-w-[190px] sm:px-3 lg:max-w-[320px]"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-4 w-4 shrink-0 text-topbar-icon" />
            <span className="truncate">Search...</span>
          </span>
          <kbd className="hidden rounded border border-border bg-bg-surface px-1.5 py-0.5 text-[10px] font-medium text-text-muted xl:inline-block">
            Ctrl+K
          </kbd>
        </button>
      </div>

      <div className="relative flex shrink-0 items-center gap-1 sm:gap-2">
        {/* Read-Only My Plan & Usage Indicator (Agency Admin) */}
        {isAgencyAdmin && myPlan && (
          <div
            data-tour="plan-badge"
            title={`Active Plan: ${myPlan.planName} (${myPlan.billingCycle}) • Renews ${myPlan.endDate}`}
            className="hidden min-h-[34px] items-center gap-1.5 rounded-full border border-border bg-bg px-2.5 text-[11px] font-medium text-text-secondary lg:inline-flex"
          >
            <Crown className="h-3.5 w-3.5 text-primary" />
            <span className="font-semibold text-text">{myPlan.planName}</span>
            <span>•</span>
            <span>
              {myPlan.usedSeats}/{myPlan.maxEmployeeSeats} seats
            </span>
            <span className="hidden xl:inline">• Renews {myPlan.endDate}</span>
          </div>
        )}

        {/* Take a Tour / Help (Non-Super Admin) */}
        {user?.role !== 'Super Admin' && (
          <button
            type="button"
            data-tour="tour-button"
            onClick={() => startPageTour(currentPageKey, { manual: true })}
            title="Take a Tour of this page"
            aria-label="Take a Tour"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-border bg-bg-surface px-2.5 text-xs font-medium text-text-secondary hover:bg-bg-muted hover:text-primary"
          >
            <HelpCircle className="h-4 w-4" />
            <span className="hidden xl:inline">Tour</span>
          </button>
        )}

        {/* Wallet Balance & SIP Pill (Super Admin exclusive) */}
        {user?.role === 'Super Admin' && (
          <button
            type="button"
            onClick={() => navigate('/voice-credits')}
            title={`Vobiz Wallet Balance: ₹${walletBalanceInr} | SIP: ${sipStatus}`}
            className={cn(
              'hidden min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors duration-150 ease-in-out lg:inline-flex',
              lowBalance
                ? 'border-warning/40 bg-warning-soft text-warning-fg'
                : 'border-border bg-bg-surface text-text',
            )}
          >
            <span className={cn('h-2 w-2 rounded-full', sipStatus === 'registered' ? 'bg-[var(--ptp)]' : 'bg-warning')} />
            <span>₹{walletBalanceInr.toFixed(0)}</span>
          </button>
        )}

        {/* Agent Status Pill */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setStatusOpen((v) => !v)}
            aria-label="Change agent status"
            className="flex min-h-[40px] items-center gap-2 rounded-full border border-border bg-bg-surface px-2.5 text-xs font-medium text-text hover:bg-bg-muted sm:px-3"
          >
            <span className={cn('h-2.5 w-2.5 rounded-full', STATUS_DOT[displayStatus])} />
            <span className="hidden sm:inline">{displayStatus}</span>
          </button>

          {statusOpen && (
            <div className="absolute right-0 top-full z-40 mt-2 w-40 rounded-card border border-border bg-bg-surface p-1.5 shadow-elevated">
              {(['Available', 'Break', 'Offline'] as AgentStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => void handleStatusChange(st)}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-text hover:bg-bg-muted"
                >
                  <span className={cn('h-2 w-2 rounded-full', STATUS_DOT[st])} />
                  {st}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Badge Buttons (18px+ pill, 12px bold text, AA contrast) */}
        <div className="flex items-center gap-0.5 sm:gap-1">
          {badgeIcons.map(({ key, label, count, Icon }) => (
            <button
              key={key}
              type="button"
              title={label}
              aria-label={`${label}: ${count}`}
              aria-expanded={activePanel === key}
              onClick={() => void openPanel(key)}
              className={cn(
                'relative flex h-10 w-10 items-center justify-center rounded-control text-topbar-icon hover:bg-bg-muted hover:text-text sm:h-11 sm:w-11',
                key !== 'notifications' && 'hidden lg:flex',
                activePanel === key && 'bg-primary-soft text-primary',
              )}
            >
              <Icon className="h-[18px] w-[18px]" />
              {count > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-badge px-1 text-[12px] font-bold leading-none text-badge-fg">
                  {count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Interactive Panel Popover */}
        {activePanel && (
          <div
            role="dialog"
            aria-label={`${activePanel} panel`}
            className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-card border border-border bg-bg-surface p-3 shadow-elevated sm:w-96"
          >
            <div className="mb-2.5 flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text">
                {activePanel === 'calls' && 'Live Active Calls'}
                {activePanel === 'devices' && 'Connected Devices'}
                {activePanel === 'screenShare' && 'Active Screen Shares'}
                {activePanel === 'notifications' && 'Notifications'}
              </h3>
              {activePanel === 'notifications' && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {activePanel === 'calls' && (
                <>
                  {panelsData?.activeCalls.length ? (
                    panelsData.activeCalls.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setActivePanel(null);
                          navigate(`/search-ac?q=${encodeURIComponent(c.accountNumber)}`);
                        }}
                        className="flex w-full items-center justify-between rounded-lg border border-border p-2.5 text-left hover:border-primary"
                      >
                        <div>
                          <p className="font-semibold text-text">{c.agentName}</p>
                          <p className="text-text-muted">
                            {c.accountNumber} • {c.customerName}
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge variant={c.status === 'Connected' ? 'success' : 'warning'}>{c.status}</Badge>
                          <p className="mt-1 text-[11px] text-text-muted">{c.durationSec}s ({c.direction})</p>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="rounded-lg border border-dashed border-border bg-bg p-4 text-center space-y-2">
                      <p className="font-medium text-text-secondary">No active calls right now</p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActivePanel(null);
                            setSoftphoneOpen(true);
                          }}
                          className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-primary-hover"
                        >
                          Open Softphone
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActivePanel(null);
                            navigate('/supervisor-board');
                          }}
                          className="rounded-lg border border-border bg-bg-surface px-3 py-1.5 text-[11px] font-semibold text-text hover:bg-bg"
                        >
                          Supervisor Board
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {activePanel === 'devices' && (
                <>
                  {panelsData?.devices.length ? (
                    panelsData.devices.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between rounded-lg border border-border p-2.5"
                      >
                        <div>
                          <p className="font-semibold text-text">{d.label}</p>
                          <p className="text-text-muted">
                            {d.type} • {d.owner}
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge variant={d.status === 'Online' ? 'success' : 'warning'}>{d.status}</Badge>
                          <p className="mt-1 text-[11px] text-text-muted">
                            {d.latencyMs > 0 ? `${d.latencyMs}ms` : 'Standby'}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-lg border border-dashed border-border bg-bg p-4 text-center space-y-2">
                      <p className="font-medium text-text-secondary">No SIP/audio devices connected</p>
                      <button
                        type="button"
                        onClick={() => {
                          setActivePanel(null);
                          setSoftphoneOpen(true);
                        }}
                        className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-primary-hover"
                      >
                        Open Softphone
                      </button>
                    </div>
                  )}
                  <div className="space-y-2 rounded-lg border border-border bg-bg p-2.5">
                    <p className="text-[11px] font-semibold text-text">
                      PC / Softphone Readiness (Local Device)
                    </p>
                    <p className="text-[11px] text-text-muted">
                      SIP: <strong className="text-text">{sipStatus}</strong>
                    </p>
                    {micTestResult && <p className="text-[11px] text-primary">{micTestResult}</p>}
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => void runPcDeviceTest()}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Test Mic / Audio Device
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePanel(null);
                        navigate('/telephony-settings');
                      }}
                      className="text-[11px] font-semibold text-text-secondary hover:text-text"
                    >
                      Telephony Settings
                    </button>
                  </div>
                </>
              )}

              {activePanel === 'screenShare' && (
                <>
                  {panelsData?.screenShares.length ? (
                    panelsData.screenShares.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded-lg border border-border p-2.5"
                      >
                        <div>
                          <p className="font-semibold text-text">{s.agentName}</p>
                          <p className="text-text-muted">
                            {s.supervisorName} • {s.accountNumber}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-text-muted">{formatTimeAgo(s.startedAt)}</span>
                          {sharingScreenId === s.id && (
                            <button
                              type="button"
                              onClick={() => void stopScreenShare(s.id)}
                              className="rounded bg-danger-soft px-2 py-1 text-[10px] font-semibold text-danger-fg"
                            >
                              Stop
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-lg border border-dashed border-border bg-bg p-4 text-center">
                      <p className="font-medium text-text-secondary">No active screen share sessions</p>
                    </div>
                  )}
                  <div className="pt-1 flex justify-end gap-2">
                    {sharingScreenId ? (
                      <button
                        type="button"
                        onClick={() => void stopScreenShare()}
                        className="w-full rounded-lg bg-danger px-3 py-2 text-[11px] font-semibold text-white hover:opacity-90"
                      >
                        Stop Sharing Screen
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void startScreenShare()}
                        className="w-full rounded-lg bg-primary px-3 py-2 text-[11px] font-semibold text-white hover:bg-primary-hover"
                      >
                        Start Screen Share
                      </button>
                    )}
                  </div>
                </>
              )}

              {activePanel === 'notifications' && isEmployeeUser && myReminders.length > 0 && (
                <div className="space-y-2 border-b border-border pb-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                    My Callback Reminders
                  </p>
                  {myReminders.map((rem) => (
                    <div key={rem.id} className="rounded-lg border border-primary/30 bg-primary-soft/30 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-text">
                          {rem.accountNumber} • {rem.customerNameMasked}
                        </span>
                        <Badge variant={rem.status === 'overdue' ? 'danger' : 'warning'}>{rem.status}</Badge>
                      </div>
                      <p className="mt-0.5 text-[11px] text-text-muted">Due: {rem.dueAt.slice(0, 16).replace('T', ' ')}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            void apiFetch(`/reminders/${rem.id}/read`, { method: 'PATCH' });
                            setMyReminders((prev) =>
                              prev.map((x) => (x.id === rem.id ? { ...x, readAt: new Date().toISOString() } : x)),
                            );
                          }}
                          className="rounded border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-bg-muted"
                        >
                          Mark Read
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void apiFetch(`/reminders/${rem.id}/snooze`, {
                              method: 'POST',
                              body: JSON.stringify({ minutes: 15 }),
                            }).then(() => setMyReminders((prev) => prev.filter((x) => x.id !== rem.id)));
                          }}
                          className="rounded border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-bg-muted"
                        >
                          Snooze 15m
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void apiFetch(`/reminders/${rem.id}/complete`, { method: 'POST' }).then(() =>
                              setMyReminders((prev) => prev.filter((x) => x.id !== rem.id)),
                            );
                          }}
                          className="rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-white"
                        >
                          Complete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activePanel === 'notifications' &&
                panelsData?.notifications.map((n) => (
                  <div
                    key={n.id}
                    className={cn(
                      'rounded-lg border p-2.5 transition-colors',
                      n.read ? 'border-border bg-bg/40 opacity-75' : 'border-primary/30 bg-primary-soft/40',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.read) void markNotificationRead(n.id);
                          if (n.accountNumber) {
                            setActivePanel(null);
                            navigate(`/search-ac?q=${encodeURIComponent(n.accountNumber)}`);
                          }
                        }}
                        className="text-left"
                      >
                        <p className="font-semibold text-text">{n.title}</p>
                        <p className="mt-0.5 text-text-secondary">{n.message}</p>
                      </button>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="shrink-0 text-[11px] font-medium text-primary hover:underline"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[10px] text-text-muted">{formatTimeAgo(n.createdAt)}</p>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Profile Menu */}
        <div className="relative">
          <button
            type="button"
            data-tour="profile-menu"
            onClick={() => {
              setStatusOpen(false);
              setActivePanel(null);
              setProfileOpen((v) => !v);
            }}
            aria-label="Open profile menu"
            className="flex min-h-[44px] items-center gap-2 rounded-control px-1.5 hover:bg-bg-muted sm:px-2"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
              {user?.avatarInitials || 'AM'}
            </div>
            <div className="hidden text-left lg:block">
              <p className="text-xs font-semibold leading-tight text-text">{user?.name || 'Admin'}</p>
              <p className="text-[11px] leading-tight text-text-muted">{user?.role || 'Admin'}</p>
            </div>
          </button>

          {profileOpen && (
            <div className="absolute right-0 top-full z-40 mt-2 w-64 rounded-card border border-border bg-bg-surface p-2 shadow-elevated">
              <div className="border-b border-border px-3 py-2">
                <p className="text-xs font-semibold text-text">{user?.name}</p>
                <p className="truncate text-[11px] text-text-muted">{user?.email}</p>
                <div className="mt-2 rounded-lg border border-border bg-bg px-2.5 py-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    Assigned Mobile
                  </p>
                  <p className="font-mono text-xs font-semibold text-text">
                    {user?.assignedMobileNumber || 'Not assigned'}
                  </p>
                  {user?.role !== 'Super Admin' && (
                    <p className="mt-1 text-[10px] leading-snug text-primary">
                      To update or change your assigned mobile number, please contact your Super Admin.
                    </p>
                  )}
                </div>
              </div>
              {user?.role !== 'Super Admin' && (
                <div className="mt-1 space-y-0.5 border-b border-border pb-1">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      void resetAllTours();
                      addToast({ title: 'All product tours restarted', variant: 'success' });
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-text hover:bg-bg-muted"
                  >
                    <RotateCcw className="h-4 w-4 text-primary" />
                    Restart all tours
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      const nextDisabled = !toursDisabled;
                      void toggleToursDisabled(nextDisabled);
                      addToast({
                        title: nextDisabled ? 'Auto-tours turned off' : 'Auto-tours turned on',
                        variant: 'default',
                      });
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-text hover:bg-bg-muted"
                  >
                    <span className="flex items-center gap-2">
                      <Compass className="h-4 w-4 text-primary" />
                      Turn tours {toursDisabled ? 'on' : 'off'}
                    </span>
                    <span className="text-[10px] font-semibold text-text-muted">
                      {toursDisabled ? 'OFF' : 'ON'}
                    </span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  logout();
                }}
                className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-danger-fg hover:bg-danger-soft"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
