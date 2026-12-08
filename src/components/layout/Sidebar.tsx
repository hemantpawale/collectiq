import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { useUIStore } from '@/store/useUIStore';
import { NAV_GROUPS } from './navConfig';

export function Sidebar() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const userRole = user?.role;
  const { sidebarCollapsed, mobileDrawerOpen, setMobileDrawerOpen } = useUIStore();
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('solvance_sidebar_groups');
      if (saved) return JSON.parse(saved) as Record<string, boolean>;
    } catch {
      // ignore storage errors
    }
    return {
      Dashboard: true,
      'Portfolio Settings': location.pathname.startsWith('/portfolio-settings'),
    };
  });

  const toggleGroup = (label: string, currentExpanded: boolean) => {
    setExpandedGroups((prev) => {
      const next = { ...prev, [label]: !currentExpanded };
      try {
        localStorage.setItem('solvance_sidebar_groups', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const isPathActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const navContent = (isMobile = false) => (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-fg">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-sidebar-line px-4">
        <Link to="/" className="flex items-center" onClick={() => setMobileDrawerOpen(false)}>
          {!sidebarCollapsed || isMobile ? (
            <img
              src="/brand/solvance-logo-reversed.svg"
              alt="Solvance"
              className="h-8 w-auto max-w-[180px] object-contain"
            />
          ) : (
            <img
              src="/brand/solvance-icon.svg"
              alt="Solvance"
              className="h-8 w-8 object-contain"
            />
          )}
        </Link>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-activeFg"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav aria-label="Main navigation" className="no-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto px-[14px] py-[20px]">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {(!sidebarCollapsed || isMobile) && (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                {group.title}
              </p>
            )}
            <ul className="space-y-1">
              {group.items
                .filter(
                  (item) =>
                    (!item.superAdminOnly || userRole === 'Super Admin') &&
                    (!item.agencyAdminOnly || userRole === 'Agency Admin' || userRole === 'Admin') &&
                    (!item.adminOrManagerOnly ||
                      userRole === 'Super Admin' ||
                      userRole === 'Agency Admin' ||
                      userRole === 'Admin' ||
                      userRole === 'Manager' ||
                      user?.canUploadAndDelete !== false),
                )
                .map((item) => {
                const Icon = item.icon;
                const hasChildren = Boolean(item.children?.length);
                const anyChildActive =
                  item.children?.some((c) => isPathActive(c.path)) ?? isPathActive(item.path);
                const isExpanded = expandedGroups[item.label] ?? anyChildActive;

                if (hasChildren && (!sidebarCollapsed || isMobile)) {
                  return (
                    <li key={item.label}>
                      <button
                        type="button"
                        onClick={() => toggleGroup(item.label, isExpanded)}
                        aria-expanded={isExpanded}
                        className={cn(
                          'relative flex min-h-[44px] w-full items-center justify-between rounded-[10px] px-[12px] py-[10px] text-sm font-medium transition-colors duration-150 ease-in-out',
                          anyChildActive
                            ? 'bg-sidebar-active text-sidebar-activeFg shadow-xs'
                            : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-activeFg',
                        )}
                      >
                        <span className="flex items-center gap-3">
                          {item.accentBadge ? (
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                          ) : (
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0',
                                anyChildActive ? 'text-sidebar-activeIcon' : 'text-sidebar-fg',
                              )}
                            />
                          )}
                          <span>{item.label}</span>
                        </span>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      {isExpanded && (
                        <ul className="mt-1 space-y-0.5 pl-9">
                          {item.children!.map((sub) => {
                            const subActive = location.pathname === sub.path;
                            return (
                              <li key={sub.path}>
                                <Link
                                  to={sub.path}
                                  onClick={() => setMobileDrawerOpen(false)}
                                  className={cn(
                                    'relative flex min-h-[36px] items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors duration-150',
                                    subActive
                                      ? 'bg-sidebar-hover font-semibold text-sidebar-activeFg'
                                      : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-activeFg',
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'h-1.5 w-1.5 shrink-0 rounded-full',
                                      subActive ? 'bg-primary' : 'bg-sidebar-muted/60',
                                    )}
                                  />
                                  {sub.label}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                }

                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      data-tour={item.path.replace('/', '') || 'dashboard'}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => setMobileDrawerOpen(false)}
                      className={cn(
                        'relative flex min-h-[44px] items-center gap-3 rounded-[10px] px-[12px] py-[10px] text-sm font-medium transition-colors duration-150 ease-in-out',
                        anyChildActive
                          ? 'bg-sidebar-active text-sidebar-activeFg shadow-xs'
                          : 'text-sidebar-fg hover:bg-sidebar-hover hover:text-sidebar-activeFg',
                        sidebarCollapsed && !isMobile && 'justify-center px-0',
                      )}
                    >
                      {item.accentBadge ? (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            anyChildActive ? 'text-sidebar-activeIcon' : 'text-sidebar-fg',
                          )}
                        />
                      )}
                      {(!sidebarCollapsed || isMobile) && <span>{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <>
      <aside
        className={cn(
          'hidden h-full shrink-0 border-r border-sidebar-line bg-sidebar transition-all duration-200 md:block',
          sidebarCollapsed ? 'w-[72px]' : 'w-[248px]',
        )}
      >
        <div className="h-full">{navContent(false)}</div>
      </aside>

      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-[var(--backdrop)] backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 border-r border-sidebar-line shadow-elevated">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
