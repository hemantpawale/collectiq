import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, EmptyState, ErrorState, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';

interface AnalysisData {
  bucketRecovery: { bucket: string; accounts: number; overdueLakhs: number; ptpLakhs: number }[];
  hourlyTrend: { hour: string; calls: number; ptp: number }[];
}

export function AnalysisPage() {
  const [data, setData] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AnalysisData>('/dashboard/analysis');
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load analysis');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div data-tour="analysis-header">
        <PageHeader
          title="Portfolio & Dialer Analysis"
          breadcrumbs={['Dashboard', 'Analysis']}
          onRefresh={() => void load()}
          refreshing={loading}
        />
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      <div data-tour="analysis-content" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-1 text-base font-semibold text-text">Bucket Overdue vs PTP (₹ Lakhs)</h2>
          <p className="mb-4 text-xs text-text-muted">Comparison across delinquency buckets</p>
          {loading || !data ? (
            <Skeleton className="h-72 w-full" />
          ) : data.bucketRecovery.length === 0 ? (
            <div className="flex h-72 items-center justify-center">
              <EmptyState
                title="No delinquency bucket data"
                description="Upload a portfolio CSV/Excel sheet to analyze bucket-wise overdue vs PTP commitments."
              />
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.bucketRecovery}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis dataKey="bucket" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--surface)',
                      color: 'var(--foreground)',
                    }}
                  />
                  <Legend />
                  <Bar dataKey="overdueLakhs" name="Overdue (₹L)" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="ptpLakhs" name="PTP Commitment (₹L)" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 text-base font-semibold text-text">Hourly Call &amp; PTP Velocity</h2>
          <p className="mb-4 text-xs text-text-muted">Contact-center hourly conversion trend</p>
          {loading || !data ? (
            <Skeleton className="h-72 w-full" />
          ) : data.hourlyTrend.length === 0 ? (
            <div className="flex h-72 items-center justify-center">
              <EmptyState
                title="No hourly velocity data yet"
                description="Call volume and PTP conversions per hour will chart once calls are logged."
              />
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.hourlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                  <XAxis dataKey="hour" stroke="var(--muted-foreground)" fontSize={12} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '10px',
                      borderColor: 'var(--border)',
                      backgroundColor: 'var(--surface)',
                      color: 'var(--foreground)',
                    }}
                  />
                  <Legend />
                  <Line type="monotone" dataKey="calls" name="Calls Handled" stroke="var(--chart-1)" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="ptp" name="PTPs Secured" stroke="var(--chart-3)" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
