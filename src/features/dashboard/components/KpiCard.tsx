import { useEffect, useState } from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { KpiCardData } from '@/types';
import { cn, formatCompactCurrency } from '@/lib/utils';

const GRADIENT_MAP: Record<KpiCardData['key'], string> = {
  PTP: 'var(--kpi-ptp)',
  CBK: 'var(--kpi-cbk)',
  BPTP: 'var(--kpi-bptp)',
  LPTP: 'var(--kpi-lptp)',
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
  const isLptp = data.key === 'LPTP';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        background: GRADIENT_MAP[data.key],
        color: isLptp ? 'var(--kpi-lptp-fg)' : '#FFFFFF',
      }}
      className={cn(
        'group relative flex w-full flex-col justify-between overflow-hidden rounded-card p-5 text-left shadow-soft transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated',
        active && 'ring-4 ring-ring/50 ring-offset-2 ring-offset-bg',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span
            className={cn(
              'inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide',
              isLptp ? 'bg-navy-900/15 text-navy-900' : 'bg-black/20 text-white',
            )}
          >
            {data.key}
          </span>
          <p className="mt-1.5 text-sm font-medium opacity-95">{data.label}</p>
        </div>

        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
            isLptp ? 'bg-navy-900/15 text-navy-900' : 'bg-black/20 text-white',
          )}
        >
          {isPositive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          {isPositive ? `+${data.deltaPct}%` : `${data.deltaPct}%`}
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-bold tracking-tight tabular-nums">{animatedCount}</p>
          <p className="mt-0.5 text-xs font-medium opacity-90">
            {formatCompactCurrency(data.amount)} vs yesterday
          </p>
        </div>

        <div className="h-12 w-24 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparkData}>
              <Line
                type="monotone"
                dataKey="v"
                stroke={isLptp ? 'var(--kpi-lptp-fg)' : 'currentColor'}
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
