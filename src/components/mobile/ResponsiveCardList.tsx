import { ChevronRight } from 'lucide-react';
import { Badge } from '@/components/ui/Primitives';

export interface MobileCardItem {
  id: string;
  primary: string;
  secondary?: string;
  meta?: string;
  status?: string;
  statusVariant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';
  onClick?: () => void;
}

export function ResponsiveCardList({
  items,
  emptyText = 'No records found',
}: {
  items: MobileCardItem[];
  emptyText?: string;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-bg-surface p-6 text-center text-sm text-text-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[20px] border border-border bg-bg-surface px-4 py-3 text-left shadow-soft transition-transform duration-150 active:scale-[0.97]"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-text">{item.primary}</p>
            {item.secondary && (
              <p className="mt-0.5 truncate text-xs text-text-secondary">{item.secondary}</p>
            )}
            {item.meta && (
              <p className="mt-0.5 truncate text-[11px] text-text-muted">{item.meta}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {item.status && (
              <Badge variant={item.statusVariant || 'neutral'} showIcon={false}>
                {item.status}
              </Badge>
            )}
            <ChevronRight className="h-4 w-4 text-text-muted" />
          </div>
        </button>
      ))}
    </div>
  );
}
