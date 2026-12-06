import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import { useAppMode } from '@/hooks/useAppMode';
import { cn, formatTimeAgo } from '@/lib/utils';

interface PageHeaderProps {
  title: string;
  description?: string;
  breadcrumbs: string[];
  actions?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  lastUpdated?: string;
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  onRefresh,
  refreshing = false,
  lastUpdated,
}: PageHeaderProps) {
  const { isMobileApp } = useAppMode();

  if (isMobileApp) {
    if (!actions && !onRefresh && !lastUpdated) return null;
    return (
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          {lastUpdated ? (
            <span className="text-[11px] font-medium text-text-muted">
              Updated {formatTimeAgo(lastUpdated)}
            </span>
          ) : description ? (
            <p className="truncate text-xs text-text-muted">{description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {actions}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh"
              className="flex h-9 items-center gap-1.5 rounded-full border border-border bg-bg-surface px-3 text-xs font-medium text-text-secondary active:scale-95"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <nav aria-label="Breadcrumb" className="mb-1 flex items-center gap-1.5 text-xs text-text-muted">
          {breadcrumbs.map((crumb, idx) => (
            <span key={crumb} className="flex items-center gap-1.5">
              {idx > 0 && <span>/</span>}
              <span
                className={
                  idx === breadcrumbs.length - 1
                    ? 'font-semibold text-primary-hover'
                    : ''
                }
              >
                {crumb}
              </span>
            </span>
          ))}
        </nav>
        <h1 className="text-2xl font-bold tracking-tight text-text">{title}</h1>
        {description && <p className="mt-1 text-xs text-text-muted">{description}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {lastUpdated && (
          <span className="text-xs text-text-muted">Updated {formatTimeAgo(lastUpdated)}</span>
        )}
        {onRefresh && (
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
            Refresh
          </Button>
        )}
        {actions}
      </div>
    </div>
  );
}
