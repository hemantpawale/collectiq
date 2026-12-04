import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, Shield, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';
import { NAV_GROUPS } from './navConfig';

export function Sidebar() {
  const location = useLocation();
  const { sidebarCollapsed, mobileDrawerOpen, setMobileDrawerOpen } = useUIStore();
  const [dashboardExpanded, setDashboardExpanded] = useState(true);

  const isPathActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const navContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-bg-surface">
      <div className="flex h-16 items-center justify-between border-b border-border px-4">
        <Link to="/" className="flex items-center gap-2.5" onClick={() => setMobileDrawerOpen(false)}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Shield className="h-5 w-5" />
          </div>
          {(!sidebarCollapsed || isMobile) && (
            <div>
              <span className="text-base font-bold tracking-tight text-text">CollectIQ</span>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Collections Suite
              </span>
            </div>
          )}
        </Link>
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-text-muted hover:bg-bg-muted"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            {(!sidebarCollapsed || isMobile) && (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {group.title}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const hasChildren = Boolean(item.children?.length);
                const anyChildActive =
                  item.children?.some((c) => isPathActive(c.path)) ?? isPathActive(item.path);

                if (hasChildren && (!sidebarCollapsed || isMobile)) {
                  return (
                    <li key={item.label}>
                      <button
                        type="button"
                        onClick={() => setDashboardExpanded((v) => !v)}
                        aria-expanded={dashboardExpanded}
                        className={cn(
                          'flex min-h-[44px] w-full items-center justify-between rounded-control px-3 text-sm font-medium transition-colors',
                          anyChildActive
                            ? 'bg-primary-soft text-primary'
                            : 'text-text-secondary hover:bg-bg-muted hover:text-text',
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {dashboardExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>
                      {dashboardExpanded && (
                        <ul className="mt-1 space-y-0.5 pl-9">
                          {item.children!.map((sub) => (
                            <li key={sub.path}>
                              <Link
                                to={sub.path}
                                onClick={() => setMobileDrawerOpen(false)}
                                className={cn(
                                  'flex min-h-[38px] items-center rounded-lg px-2.5 text-xs font-medium transition-colors',
                                  location.pathname === sub.path
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-text-secondary hover:bg-bg-muted hover:text-text',
                                )}
                              >
                                {sub.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                }

                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => setMobileDrawerOpen(false)}
                      className={cn(
                        'flex min-h-[44px] items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors',
                        anyChildActive
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-text-secondary hover:bg-bg-muted hover:text-text',
                        sidebarCollapsed && !isMobile && 'justify-center px-0',
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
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
          'hidden shrink-0 border-r border-border transition-all duration-200 md:block',
          sidebarCollapsed ? 'w-[72px]' : 'w-64',
        )}
      >
        <div className="sticky top-0 h-screen">{navContent(false)}</div>
      </aside>

      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 border-r border-border shadow-elevated">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
