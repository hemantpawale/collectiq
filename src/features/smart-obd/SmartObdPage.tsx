import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FastForward, Pause, Phone, PhoneCall, Play, Radio, Square } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge, Button, Card, Skeleton } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useTelephonyStore } from '@/store/useTelephonyStore';
import { useUIStore } from '@/store/useUIStore';
import { Account, AutoDialQueue, AutoDialQueueItem, PortfolioConfig } from '@/types';
import { formatCurrency } from '@/lib/utils';

export function SmartObdPage() {
  const navigate = useNavigate();
  const addToast = useUIStore((s) => s.addToast);
  const { activeCall, wrapUpCall, setSoftphoneOpen, dialOutbound, providerMode } = useTelephonyStore();

  const [portfolios, setPortfolios] = useState<PortfolioConfig[]>([]);
  const [selectedCampaign, setSelectedCampaign] = useState('');
  const [queue, setQueue] = useState<Account[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickPhone, setQuickPhone] = useState('');
  const [dialIndex, setDialIndex] = useState(0);

  // Durable Auto Dial State
  const [preview, setPreview] = useState<{
    eligible: AutoDialQueueItem[];
    excluded: Array<{ accountId: string; accountNumber: string; reason: string }>;
  } | null>(null);
  const [autoQueue, setAutoQueue] = useState<AutoDialQueue | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [pfRes, accRes, activeRes] = await Promise.all([
        apiFetch<{ portfolios: PortfolioConfig[] }>('/portfolios'),
        apiFetch<{ items: Account[] }>(
          `/accounts?period=all&page=1&pageSize=25${
            selectedCampaign ? `&campaign=${encodeURIComponent(selectedCampaign)}` : ''
          }`,
        ),
        apiFetch<{ queue: AutoDialQueue | null }>('/smart-ob/auto-dial/active').catch(() => ({ queue: null })),
      ]);
      setPortfolios(pfRes.portfolios);
      setQueue(accRes.items);
      setAutoQueue(activeRes.queue);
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
      // Use opaque accountId quick-dial so masked phones are never exposed
      await apiFetch('/smart-ob/quick-dial', {
        method: 'POST',
        body: JSON.stringify({ accountId: acc.id }),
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

  const handlePreviewAutoDial = async () => {
    const ids = selectedIds.length > 0 ? selectedIds : queue.slice(0, 5).map((a) => a.id);
    try {
      const res = await apiFetch<NonNullable<typeof preview>>('/smart-ob/auto-dial/preview', {
        method: 'POST',
        body: JSON.stringify({ accountIds: ids }),
      });
      setPreview(res);
    } catch (err) {
      addToast({ title: 'Preview failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleStartAutoDial = async () => {
    const ids = preview ? preview.eligible.map((e) => e.accountId) : selectedIds;
    try {
      const res = await apiFetch<{ queue: AutoDialQueue }>('/smart-ob/auto-dial/start', {
        method: 'POST',
        body: JSON.stringify({ accountIds: ids, campaign: selectedCampaign }),
      });
      setAutoQueue(res.queue);
      setPreview(null);
      addToast({ title: `Auto Dial started (${res.queue.items.length} accounts)`, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Unable to start Auto Dial', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  const handleAutoAction = async (action: 'next' | 'break' | 'resume' | 'stop') => {
    if (!autoQueue) return;
    try {
      const res = await apiFetch<{ queue: AutoDialQueue }>(`/smart-ob/auto-dial/${autoQueue.id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ outcome: 'completed' }),
      });
      setAutoQueue(res.queue);
      addToast({ title: `Auto Dial: ${action}`, variant: 'success' });
    } catch (err) {
      addToast({ title: 'Action failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div data-tour="smart-obd-header" className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1">
          <PageHeader
            title="Smart OB & Auto Dial"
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
          <Button variant="outline" onClick={() => navigate('/call-logs')}>
            All Call History
          </Button>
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

      {/* Quick Dial & Filter */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <p className="mb-2 text-xs font-semibold text-text">Quick Dial (Permitted Numbers)</p>
          <form onSubmit={handleQuickDial} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={quickPhone}
              onChange={(e) => setQuickPhone(e.target.value)}
              placeholder="Enter 10-digit or +91 number"
              className="min-h-[40px] flex-1 rounded-control border border-border bg-bg-surface px-3 text-sm"
            />
            <Button type="submit">
              <PhoneCall className="h-4 w-4" /> Quick Dial
            </Button>
          </form>
        </Card>

        <Card className="p-4">
          <p className="mb-2 text-xs font-semibold text-text">Campaign / Auto Dial Controls</p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCampaign}
              onChange={(e) => setSelectedCampaign(e.target.value)}
              className="min-h-[40px] flex-1 rounded-control border border-border bg-bg-surface px-3 text-xs"
            >
              <option value="">All Campaigns</option>
              {portfolios.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => void handlePreviewAutoDial()}>
              Preview Auto Dial ({selectedIds.length || Math.min(5, queue.length)})
            </Button>
          </div>
        </Card>
      </div>

      {/* Auto Dial Preview */}
      {preview && (
        <Card className="space-y-3 border-primary/40 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-text">
              Auto Dial Preview: {preview.eligible.length} eligible • {preview.excluded.length} excluded
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => void handleStartAutoDial()} disabled={preview.eligible.length === 0}>
                <Play className="h-3.5 w-3.5" /> Start Auto Dial
              </Button>
            </div>
          </div>
          {preview.excluded.length > 0 && (
            <p className="text-text-muted">
              Excluded: {preview.excluded.map((e) => `${e.accountNumber} (${e.reason})`).join(', ')}
            </p>
          )}
        </Card>
      )}

      {/* Active Auto Dial Queue */}
      {autoQueue && (
        <Card className="space-y-3 border-primary p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant={autoQueue.status === 'running' ? 'success' : autoQueue.status === 'paused' ? 'warning' : 'neutral'}>
                Auto Dial: {autoQueue.status.toUpperCase()}
              </Badge>
              <span>
                Progress: {autoQueue.items.filter((i) => !['pending', 'dialing'].includes(i.status)).length} /{' '}
                {autoQueue.items.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {autoQueue.status === 'running' && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void handleAutoAction('next')}>
                    Complete &amp; Next
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void handleAutoAction('break')}>
                    <Pause className="h-3.5 w-3.5" /> Break / Pause
                  </Button>
                </>
              )}
              {autoQueue.status === 'paused' && (
                <Button size="sm" onClick={() => void handleAutoAction('resume')}>
                  <Play className="h-3.5 w-3.5" /> Resume
                </Button>
              )}
              {(autoQueue.status === 'running' || autoQueue.status === 'paused') && (
                <Button size="sm" variant="danger" onClick={() => void handleAutoAction('stop')}>
                  <Square className="h-3.5 w-3.5" /> Stop Queue
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {autoQueue.items.map((it) => (
              <Badge
                key={it.id}
                variant={
                  it.status === 'dialing'
                    ? 'info'
                    : it.status === 'completed'
                      ? 'success'
                      : it.status === 'skipped' || it.status === 'failed'
                        ? 'danger'
                        : 'neutral'
                }
              >
                #{it.order} {it.accountNumber} ({it.status})
              </Badge>
            ))}
          </div>
        </Card>
      )}

      {/* Queue Table */}
      <Card className="p-4">
        {loading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-2">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={queue.length > 0 && selectedIds.length === queue.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? queue.map((a) => a.id) : [])}
                    />
                  </th>
                  <th className="py-2 pr-3 font-medium">Account #</th>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">Campaign</th>
                  <th className="py-2 pr-3 font-medium">DPD</th>
                  <th className="py-2 pr-3 font-medium">Overdue</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {queue.map((acc, idx) => (
                  <tr key={acc.id} className="hover:bg-bg-muted/40">
                    <td className="py-2.5 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(acc.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, acc.id] : prev.filter((id) => id !== acc.id),
                          )
                        }
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-primary">{acc.accountNumber}</td>
                    <td className="py-2.5 pr-3">{acc.customerName}</td>
                    <td className="py-2.5 pr-3">{acc.campaign}</td>
                    <td className="py-2.5 pr-3">{acc.dpd}</td>
                    <td className="py-2.5 pr-3 font-semibold">{formatCurrency(acc.overdueAmount)}</td>
                    <td className="py-2.5 text-right">
                      <Button size="sm" onClick={() => void handleDialAccount(acc, idx)}>
                        <Phone className="h-3.5 w-3.5" /> Call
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
