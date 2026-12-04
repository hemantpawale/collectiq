import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  Laptop,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  ScreenShare,
  Search,
  Sun,
} from 'lucide-react';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { useRealtimeStore } from '@/store/useRealtimeStore';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { apiFetch } from '@/services/api';
import { AppearanceMode } from '@/styles/themes';
import {
  ActiveCallItem,
  AgentStatus,
  BadgeCounts,
  DeviceItem,
  NotificationItem,
  ScreenShareItem,
} from '@/types';
import { cn, formatTimeAgo } from '@/lib/utils';
import { Badge } from '@/components/ui/Primitives';

const STATUS_DOT: Record<string, string> = {
  Available: 'bg-success',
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
  const { user, updateStatus, logout } = useAuthStore();
  const {
    appearance,
    setAppearance,
    sidebarCollapsed,
    toggleSidebar,
    setMobileDrawerOpen,
    setCommandPaletteOpen,
    addToast,
  } = useUIStore();
  const { badgeCounts, setBadgeCounts } = useRealtimeStore();
  const { callStatusOverride, walletBalanceInr, lowWalletWarningInr, sipStatus } = useTelephonyStore();
  const displayStatus = callStatusOverride || user?.status || 'Available';
  const lowBalance = walletBalanceInr <= lowWalletWarningInr;

  const [statusOpen, setStatusOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [activePanel, setActivePanel] = useState<PanelKey>(null);
  const [panelsData, setPanelsData] = useState<PanelsPayload | null>(null);

  const openPanel = async (key: Exclude<PanelKey, null>) => {
    if (activePanel === key) {
      setActivePanel(null);
      return;
    }
    setActivePanel(key);
    try {
      const res = await apiFetch<PanelsPayload>('/topbar/panels');
      setPanelsData(res);
      setBadgeCounts(res.badgeCounts);
    } catch {
      // ignore transient error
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

  const handleAppearanceChange = async (next: AppearanceMode) => {
    setAppearance(next);
    setAppearanceOpen(false);
    try {
      await apiFetch('/auth/theme', {
        method: 'PATCH',
        body: JSON.stringify({ appearance: next }),
      });
    } catch {
      // localStorage fallback already applied
    }
  };

  const badgeIcons: { key: Exclude<PanelKey, null>; label: string; count: number; Icon: typeof Phone }[] = [
    { key: 'calls', label: 'Active calls', count: badgeCounts.calls, Icon: Phone },
    { key: 'devices', label: 'Connected devices', count: badgeCounts.devices, Icon: Monitor },
    { key: 'screenShare', label: 'Screen shares', count: badgeCounts.screenShare, Icon: ScreenShare },
    { key: 'notifications', label: 'Notifications', count: badgeCounts.notifications, Icon: Bell },
  ];

  const AppearanceIcon = appearance === 'dark' ? Moon : appearance === 'light' ? Sun : Laptop;

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border bg-topbar px-3 sm:px-4 lg:px-6">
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
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open global search"
          className="flex min-h-[40px] w-full max-w-[130px] flex-1 items-center justify-between gap-2 rounded-control border border-border bg-bg px-2.5 text-xs text-text-muted transition-colors hover:border-border-strong sm:max-w-[190px] sm:px-3 lg:max-w-[320px]"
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
        {/* Wallet Balance & SIP Pill */}
        <button
          type="button"
          onClick={() => navigate('/telephony-settings')}
          title={`Vobiz Wallet Balance: ₹${walletBalanceInr} | SIP: ${sipStatus}`}
          className={cn(
            'hidden min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold lg:inline-flex',
            lowBalance
              ? 'border-warning/40 bg-warning-soft text-warning-fg'
              : 'border-border bg-bg text-text',
          )}
        >
          <span className={cn('h-2 w-2 rounded-full', sipStatus === 'registered' ? 'bg-success' : 'bg-warning')} />
          <span>₹{walletBalanceInr.toFixed(0)}</span>
        </button>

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
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline dark:text-brand"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto text-xs">
              {activePanel === 'calls' &&
                panelsData?.activeCalls.map((c) => (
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
                ))}

              {activePanel === 'devices' &&
                panelsData?.devices.map((d) => (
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
                      <p className="mt-1 text-[11px] text-text-muted">{d.latencyMs}ms</p>
                    </div>
                  </div>
                ))}

              {activePanel === 'screenShare' &&
                panelsData?.screenShares.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setActivePanel(null);
                      navigate(`/search-ac?q=${encodeURIComponent(s.accountNumber)}`);
                    }}
                    className="flex w-full items-center justify-between rounded-lg border border-border p-2.5 text-left hover:border-primary"
                  >
                    <div>
                      <p className="font-semibold text-text">{s.agentName}</p>
                      <p className="text-text-muted">
                        Supervisor: {s.supervisorName} • {s.accountNumber}
                      </p>
                    </div>
                    <span className="text-[11px] text-text-muted">{formatTimeAgo(s.startedAt)}</span>
                  </button>
                ))}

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
                          className="shrink-0 text-[11px] font-medium text-primary hover:underline dark:text-brand"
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

        {/* Light / Dark / System Appearance Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setAppearanceOpen((v) => !v)}
            aria-label={`Appearance (${appearance})`}
            title={`Appearance: ${appearance}`}
            className="flex h-10 w-10 items-center justify-center rounded-control text-topbar-icon hover:bg-bg-muted hover:text-text sm:h-11 sm:w-11"
          >
            <AppearanceIcon className="h-[18px] w-[18px]" />
          </button>
          {appearanceOpen && (
            <div className="absolute right-0 top-full z-40 mt-2 w-36 rounded-card border border-border bg-bg-surface p-1.5 shadow-elevated">
              {(
                [
                  { id: 'light', label: 'Light', Icon: Sun },
                  { id: 'dark', label: 'Dark', Icon: Moon },
                  { id: 'system', label: 'System', Icon: Laptop },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => void handleAppearanceChange(id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium',
                    appearance === id
                      ? 'bg-primary-soft text-primary dark:text-brand'
                      : 'text-text hover:bg-bg-muted',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Profile Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setProfileOpen((v) => !v)}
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
            <div className="absolute right-0 top-full z-40 mt-2 w-56 rounded-card border border-border bg-bg-surface p-2 shadow-elevated">
              <div className="border-b border-border px-3 py-2">
                <p className="text-xs font-semibold text-text">{user?.name}</p>
                <p className="truncate text-[11px] text-text-muted">{user?.email}</p>
              </div>
              <div className="border-b border-border px-2 py-2">
                <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                  Appearance
                </p>
                <div className="grid grid-cols-3 gap-1 rounded-control bg-bg-muted p-1">
                  {(
                    [
                      { id: 'light', label: 'Light', Icon: Sun },
                      { id: 'dark', label: 'Dark', Icon: Moon },
                      { id: 'system', label: 'System', Icon: Laptop },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => void handleAppearanceChange(id)}
                      className={cn(
                        'flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors',
                        appearance === id
                          ? 'bg-bg-surface text-primary shadow-xs dark:text-brand'
                          : 'text-text-secondary hover:text-text',
                      )}
                    >
                      <Icon className="h-3 w-3" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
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
