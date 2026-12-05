import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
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

      {(actions || onRefresh) && (
        <div className="flex flex-wrap items-center gap-3">
          {actions}
          {onRefresh && (
            <>
              {lastUpdated && (
                <span className="text-xs text-text-muted">Updated {formatTimeAgo(lastUpdated)}</span>
              )}
              <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
                <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
