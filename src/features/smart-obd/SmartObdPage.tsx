import { useCallback, useEffect, useState } from 'react';
import { FastForward, Phone, PhoneCall, Radio, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { Account, PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function SmartObdPage() {
  const addToast = useUIStore((s) => s.addToast);
  const { activeCall, wrapUpCall, setSoftphoneOpen, dialOutbound, providerMode } = useTelephonyStore();

  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [queue, setQueue] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickPhone, setQuickPhone] = useState('');
  const [dialIndex, setDialIndex] = useState(0);

  // Open the dialer directly when entering Smart OBD
  useEffect(() => {
    setSoftphoneOpen(true);
  }, [setSoftphoneOpen]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [pfRes, accRes] = await Promise.all([
        apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolios'),
        apiFetch<{ items: Account[] }>(
          `/accounts?period=all&page=1&pageSize=25${
            selectedCampaign ? `&campaign=${encodeURIComponent(selectedCampaign)}` : ''
          }`,
        ),
      ]);
      setPortfolios(pfRes.portfolios);
      setQueue(accRes.items);
      setDialIndex(0);
    } finally {
      setLoading(false);
    }
  }, [selectedCampaign]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleDialAccount = async (acc: Account, idx?: number) => {
    if (activeCall || wrapUpCall) {
      addToast({
        title: wrapUpCall ? 'Complete required call wrap-up & remark first' : 'A call is already active',
        variant: 'warning',
      });
      setSoftphoneOpen(true);
      return;
    }
    try {
      setSoftphoneOpen(true);
      if (typeof idx === 'number') setDialIndex(idx + 1);
      await dialOutbound({
        to: acc.phone,
        accountId: acc.id,
      });
      addToast({ title: `Dialing ${acc.customerName}`, description: acc.accountNumber, variant: 'success' });
    } catch (err) {
      addToast({
        title: 'Dial failed',
        description: err instanceof Error ? err.message : 'Unable to start call',
        variant: 'error',
      });
    }
  };

  const handleDialNext = async () => {
    const nextAcc = queue[dialIndex] || queue[0];
    if (!nextAcc) {
      addToast({ title: 'OBD queue is empty', variant: 'warning' });
      return;
    }
    await handleDialAccount(nextAcc, dialIndex < queue.length ? dialIndex : 0);
  };

  const handleQuickDial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPhone.trim()) return;
    try {
      setSoftphoneOpen(true);
      await dialOutbound({ to: quickPhone.trim() });
      setQuickPhone('');
    } catch (err) {
      addToast({
        title: 'Dial failed',
        description: err instanceof Error ? err.message : 'Check phone number',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1">
          <PageHeader
            title="Smart OBD & Direct Dialer"
            breadcrumbs={['Smart Suite', 'SmartOBD']}
            onRefresh={() => void loadQueue()}
            refreshing={loading}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">
            <Radio className="h-3.5 w-3.5" />
            Mode: {providerMode.toUpperCase()} • Auto-Recording ON
          </Badge>
          <Button variant="outline" onClick={() => setSoftphoneOpen(true)}>
            <Phone className="h-4 w-4" />
            Open Dialer
          </Button>
          <Button onClick={() => void handleDialNext()} disabled={!queue.length}>
            <FastForward className="h-4 w-4" />
            Dial Next in Queue
          </Button>
        </div>
      </div>

      {/* Direct Quick-Dial & Portfolio Filter */}
      <Card className="p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-text-muted">Filter Queue by Portfolio</label>
            <select
              aria-label="Filter Smart OBD queue by portfolio"
              value={selectedCampaign}
              onChange={(e) => setSelectedCampaign(e.target.value)}
              className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
            >
              <option value="">All Portfolios</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.code}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleQuickDial} className="flex items-end gap-2 md:col-span-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs font-medium text-text-muted">Direct Number Dial (10-digit or +91)</label>
              <input
                type="tel"
                value={quickPhone}
                onChange={(e) => setQuickPhone(e.target.value)}
                placeholder="+919876543210"
                className="min-h-[44px] w-full rounded-control border border-border bg-bg-surface px-3 text-sm text-text"
              />
            </div>
            <Button type="submit" disabled={!quickPhone.trim()}>
              <PhoneCall className="h-4 w-4" />
              Dial Now
            </Button>
          </form>
        </div>
      </Card>

      {/* OBD Queue Table */}
      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-text">Smart OBD Calling Queue ({queue.length})</h2>
          <Button variant="ghost" size="sm" onClick={() => void loadQueue()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Queue
          </Button>
        </div>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2.5 pr-3 font-medium">Account #</th>
                  <th className="py-2.5 pr-3 font-medium">Customer</th>
                  <th className="py-2.5 pr-3 font-medium">Phone</th>
                  <th className="py-2.5 pr-3 font-medium">Portfolio</th>
                  <th className="py-2.5 pr-3 font-medium">Bucket / DPD</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Overdue</th>
                  <th className="py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {queue.map((acc, idx) => (
                  <tr key={acc.id} className={idx === dialIndex ? 'bg-primary-soft/40' : 'hover:bg-bg-muted/50'}>
                    <td className="py-3 pr-3 font-semibold text-primary dark:text-brand">{acc.accountNumber}</td>
                    <td className="py-3 pr-3 font-medium">{acc.customerName}</td>
                    <td className="py-3 pr-3 font-mono">{acc.phone}</td>
                    <td className="py-3 pr-3">{acc.campaign}</td>
                    <td className="py-3 pr-3">
                      <Badge variant="neutral">
                        {acc.bucket} • {acc.dpd}d
                      </Badge>
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                      {formatCurrency(acc.overdueAmount)}
                    </td>
                    <td className="py-3 text-right">
                      <Button size="sm" onClick={() => void handleDialAccount(acc, idx)}>
                        <Phone className="h-3.5 w-3.5" />
                        Dial
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
