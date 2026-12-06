import { useEffect, useState } from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { KpiCardData } from '@/types';
import { cn, formatCompactCurrency } from '@/lib/utils';

const KPI_THEME: Record<
  KpiCardData['key'],
  { color: string; bgTint: string; pillBg: string }
> = {
  PTP: {
    color: 'var(--ptp)',
    bgTint: 'rgba(22, 163, 74, 0.10)',
    pillBg: 'rgba(22, 163, 74, 0.15)',
  },
  CBK: {
    color: 'var(--cbk)',
    bgTint: 'rgba(2, 132, 199, 0.10)',
    pillBg: 'rgba(2, 132, 199, 0.15)',
  },
  BPTP: {
    color: 'var(--bptp)',
    bgTint: 'rgba(225, 29, 72, 0.10)',
    pillBg: 'rgba(225, 29, 72, 0.15)',
  },
  LPTP: {
    color: 'var(--lptp)',
    bgTint: 'rgba(202, 138, 4, 0.10)',
    pillBg: 'rgba(202, 138, 4, 0.15)',
  },
};

function useAnimatedNumber(target: number, duration = 450) {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    const start = display;
    const diff = target - start;
    if (diff === 0) return;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + diff * eased));
      if (progress < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return display;
}

export function KpiCard({
  data,
  active,
  onClick,
}: {
  data: KpiCardData;
  active: boolean;
  onClick: () => void;
}) {
  const animatedCount = useAnimatedNumber(data.count);
  const sparkData = data.sparkline.map((v, idx) => ({ idx, v }));
  const isPositive = data.deltaPct >= 0;
  const theme = KPI_THEME[data.key];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        backgroundColor: theme.bgTint,
        borderLeft: `4px solid ${theme.color}`,
        boxShadow: '0 1px 2px rgba(15, 36, 39, 0.06)',
      }}
      className={cn(
        'group relative flex w-full flex-col justify-between overflow-hidden rounded-card border border-border p-5 text-left transition-colors duration-150 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        active && 'ring-2 ring-primary ring-offset-2 ring-offset-bg',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span
            style={{ backgroundColor: theme.pillBg, color: theme.color }}
            className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide"
          >
            {data.key}
          </span>
          <p className="mt-1.5 text-sm font-medium text-text-secondary">{data.label}</p>
        </div>

        <span
          style={{ color: theme.color }}
          className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-semibold shadow-2xs"
        >
          {isPositive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {isPositive ? `+${data.deltaPct}%` : `${data.deltaPct}%`}
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p
            style={{ color: theme.color }}
            className="text-3xl font-bold tracking-tight tabular-nums"
          >
            {animatedCount}
          </p>
          <p className="mt-0.5 text-xs font-medium text-text-secondary">
            {formatCompactCurrency(data.amount)} vs yesterday
          </p>
        </div>

        <div className="h-12 w-24 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparkData}>
              <Line
                type="monotone"
                dataKey="v"
                stroke={theme.color}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </button>
  );
}
