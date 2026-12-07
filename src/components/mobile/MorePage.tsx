import { ChevronRight, Compass, Crown, LogOut, Moon, RotateCcw, Sun, Monitor } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { NAV_GROUPS } from '@/components/layout/navConfig';
import { useTour } from '@/components/onboarding/TourProvider';
import { triggerHaptic } from '@/hooks/useAppMode';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { AppearanceMode } from '@/styles/themes';
import { cn } from '@/lib/utils';

export function MorePage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const myPlan = useAuthStore((s) => s.myPlan);
  const logout = useAuthStore((s) => s.logout);
  const appearance = useUIStore((s) => s.appearance);
  const setAppearance = useUIStore((s) => s.setAppearance);
  const addToast = useUIStore((s) => s.addToast);
  const { toursDisabled, resetAllTours, toggleToursDisabled } = useTour();

  const userRole = user?.role;

  const canSeeItem = (item: (typeof NAV_GROUPS)[number]['items'][number]) =>
    (!item.superAdminOnly || userRole === 'Super Admin') &&
    (!item.agencyAdminOnly || userRole === 'Agency Admin' || userRole === 'Admin') &&
    (!item.adminOrManagerOnly ||
      userRole === 'Super Admin' ||
      userRole === 'Agency Admin' ||
      userRole === 'Admin' ||
      userRole === 'Manager' ||
      user?.canUploadAndDelete !== false);

  const appearanceOptions: { id: AppearanceMode; label: string; Icon: typeof Sun }[] = [
    { id: 'light', label: 'Light', Icon: Sun },
    { id: 'dark', label: 'Dark', Icon: Moon },
    { id: 'system', label: 'System', Icon: Monitor },
  ];

  return (
    <div className="space-y-5 pb-4">
      <h2 className="text-[28px] font-bold tracking-tight text-text">More</h2>

      {/* User & Plan Summary Card */}
      <div className="rounded-[20px] border border-border bg-bg-surface p-4 shadow-soft">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-base font-bold text-white">
            {user?.avatarInitials || 'SA'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-text">{user?.name}</p>
            <p className="truncate text-xs text-text-secondary">
              {user?.role} • {user?.email}
            </p>
          </div>
        </div>
        {myPlan && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-primary-soft/60 px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-primary">
              <Crown className="h-3.5 w-3.5" />
              {myPlan.planName} Plan
            </span>
            <span className="text-text-secondary">
              {myPlan.usedSeats}/{myPlan.maxEmployeeSeats} seats • Renews {myPlan.endDate}
            </span>
          </div>
        )}
      </div>

      {/* Appearance Selector */}
      <div className="space-y-2">
        <p className="px-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
          Appearance
        </p>
        <div className="grid grid-cols-3 gap-1.5 rounded-[16px] border border-border bg-bg-surface p-1.5 shadow-soft">
          {appearanceOptions.map(({ id, label, Icon }) => {
            const active = appearance === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setAppearance(id);
                }}
                className={cn(
                  'flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors',
                  active ? 'bg-primary text-white shadow-xs' : 'text-text-secondary',
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Guided Tours */}
      {userRole !== 'Super Admin' && (
        <div className="space-y-2">
          <p className="px-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
            Guided Tours
          </p>
          <div className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-bg-surface shadow-soft">
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                void resetAllTours();
                navigate('/');
                addToast({ title: 'All tours restarted', variant: 'success' });
              }}
              className="flex min-h-[48px] w-full items-center justify-between px-4 text-left text-sm font-medium text-text active:bg-bg-muted"
            >
              <span className="flex items-center gap-3">
                <RotateCcw className="h-4 w-4 text-primary" />
                Restart all tours
              </span>
              <ChevronRight className="h-4 w-4 text-text-muted" />
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                const next = !toursDisabled;
                void toggleToursDisabled(next);
                addToast({
                  title: next ? 'Auto-tours turned off' : 'Auto-tours turned on',
                  variant: 'default',
                });
              }}
              className="flex min-h-[48px] w-full items-center justify-between px-4 text-left text-sm font-medium text-text active:bg-bg-muted"
            >
              <span className="flex items-center gap-3">
                <Compass className="h-4 w-4 text-primary" />
                Auto-tours
              </span>
              <span className="rounded-full bg-bg-muted px-2.5 py-0.5 text-xs font-semibold text-text-secondary">
                {toursDisabled ? 'OFF' : 'ON'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* All Desktop Sidebar Screens grouped iOS-style */}
      {NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(canSeeItem);
        if (visibleItems.length === 0) return null;
        return (
          <div key={group.title} className="space-y-2">
            <p className="px-1 text-xs font-semibold uppercase tracking-wider text-text-muted">
              {group.title}
            </p>
            <div className="divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-bg-surface shadow-soft">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.path}>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic();
                        navigate(item.path);
                      }}
                      className="flex min-h-[48px] w-full items-center justify-between px-4 text-left text-sm font-medium text-text active:bg-bg-muted"
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 text-primary" strokeWidth={1.75} />
                        {item.label}
                      </span>
                      <ChevronRight className="h-4 w-4 text-text-muted" />
                    </button>
                    {item.children && item.children.length > 0 && (
                      <div className="border-t border-border/60 bg-bg/40 divide-y divide-border/50">
                        {item.children.map((sub) => (
                          <button
                            key={sub.path}
                            type="button"
                            onClick={() => {
                              triggerHaptic();
                              navigate(sub.path);
                            }}
                            className="flex min-h-[44px] w-full items-center justify-between pl-11 pr-4 text-left text-xs font-medium text-text-secondary active:bg-bg-muted"
                          >
                            <span>{sub.label}</span>
                            <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Sign Out */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          logout();
          navigate('/login', { replace: true });
        }}
        className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[20px] border border-danger/30 bg-bg-surface text-sm font-semibold text-danger-fg shadow-soft active:scale-[0.98]"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </div>
  );
}
