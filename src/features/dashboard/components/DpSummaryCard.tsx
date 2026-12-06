import { useRef } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Button, Card } from '@/components/ui/Primitives';
import { Account, DpCodeMetric } from '@/types';
import { downloadElementAsImage, exportToExcel, formatCompactCurrency } from '@/lib/utils';
import { useUIStore } from '@/store/useUIStore';

interface DpSummaryCardProps {
  title: string;
  subtitle: string;
  data: DpCodeMetric[];
  viewMode: 'chart' | 'grid';
  exportPrefix: string;
  filteredAccounts: Account[];
  onDrillDown: (code: string) => void;
}

export function DpSummaryCard({
  title,
  subtitle,
  data,
  viewMode,
  exportPrefix,
  filteredAccounts,
  onDrillDown,
}: DpSummaryCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const addToast = useUIStore((s) => s.addToast);

  const chartData = data.map((entry, idx) => ({
    ...entry,
    tokenColor: `var(--chart-${(idx % 8) + 1})`,
  }));

  const handleExcel = () => {
    const rows = filteredAccounts.map((a) => ({
      AccountNumber: a.accountNumber,
      Customer: a.customerName,
      CRNumber: a.crNumber,
      Disposition: a.disposition,
      Vintage: a.vintage,
      Bucket: a.bucket,
      Campaign: a.campaign,
      Agent: a.agentName,
      FOS: a.fosName,
      OverdueAmount: a.overdueAmount,
    }));
    exportToExcel(
      rows,
      `${exportPrefix}-${new Date().toISOString().slice(0, 10)}`,
      title.slice(0, 28),
    );
    addToast({
      title: 'Excel exported',
      description: `${rows.length} filtered row(s) downloaded as .xlsx`,
      variant: 'success',
    });
  };

  const handleImage = async () => {
    try {
      await downloadElementAsImage(cardRef.current, `${exportPrefix}-${Date.now()}`);
      addToast({ title: 'Image downloaded', description: `${title} saved as PNG`, variant: 'success' });
    } catch {
      addToast({ title: 'Image export failed', variant: 'error' });
    }
  };

  return (
    <Card ref={cardRef} className="flex flex-col p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-text">{title}</h3>
          <p className="text-xs text-text-secondary">{subtitle} • Click any item to drill down</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={handleExcel} aria-label={`Export ${title} to Excel`}>
            <FileSpreadsheet className="h-3.5 w-3.5 text-success-fg" />
            <span className="hidden sm:inline">Export Excel</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleImage} aria-label={`Download ${title} as image`}>
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Image</span>
          </Button>
        </div>
      </div>

      {viewMode === 'chart' ? (
        data.every((d) => d.count === 0) ? (
          <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-border bg-bg/50 text-xs text-text-muted">
            No account data yet
          </div>
        ) : (
        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  dataKey="count"
                  nameKey="code"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={2}
                  onClick={(entry) => {
                    if (entry?.code) onDrillDown(String(entry.code));
                  }}
                  className="cursor-pointer"
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.code} fill={entry.tokenColor} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: number, name: string) => [`${value} accounts`, name]}
                  contentStyle={{
                    borderRadius: '10px',
                    borderColor: 'var(--border)',
                    backgroundColor: 'var(--surface)',
                    color: 'var(--foreground)',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1">
            {chartData.map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => onDrillDown(item.code)}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs transition-colors hover:bg-bg-muted"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.tokenColor }} />
                  <span className="font-medium text-text">{item.code}</span>
                  <span className="truncate text-text-muted">{item.label}</span>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <span className="font-semibold text-primary">{item.count}</span>
                  <span className="ml-1.5 text-text-muted">({item.percentage}%)</span>
                </div>
              </button>
            ))}
          </div>
        </div>
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th className="py-2 pr-3 font-medium">Code</th>
                <th className="py-2 pr-3 font-medium">Description</th>
                <th className="py-2 pr-3 text-right font-medium">Accounts</th>
                <th className="py-2 pr-3 text-right font-medium">Overdue</th>
                <th className="py-2 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {chartData.map((item) => (
                <tr
                  key={item.code}
                  onClick={() => onDrillDown(item.code)}
                  className="cursor-pointer transition-colors hover:bg-bg-muted/60"
                >
                  <td className="py-2 pr-3 font-semibold text-primary">{item.code}</td>
                  <td className="py-2 pr-3 text-text-secondary">{item.label}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-medium">{item.count}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatCompactCurrency(item.amount)}</td>
                  <td className="py-2 text-right tabular-nums text-text-muted">{item.percentage}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
