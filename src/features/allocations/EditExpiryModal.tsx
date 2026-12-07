import { useEffect, useState } from 'react';
import { Calendar } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';
import { apiFetch } from '@/services/api';
import { useUIStore } from '@/store/useUIStore';
import { PortfolioConfig } from '@/types';
import { ModalShell } from './AllocationModals';

function addDaysFrom(baseIso: string | null | undefined, days: number): string {
  const base = baseIso && /^\d{4}-\d{2}-\d{2}/.test(baseIso) ? new Date(`${baseIso.slice(0, 10)}T00:00:00Z`) : new Date(Date.now() + 330 * 60 * 1000);
  const today = new Date(Date.now() + 330 * 60 * 1000);
  const start = base > today ? base : today;
  return new Date(start.getTime() + days * 86400_000).toISOString().slice(0, 10);
}

function formatDdmmyyyy(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return 'No expiry';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

export function EditExpiryModal({
  open,
  onClose,
  portfolio,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  portfolio: PortfolioConfig | null;
  onUpdated: (portfolio: PortfolioConfig) => void;
}) {
  const addToast = useUIStore((s) => s.addToast);
  const [expiryDate, setExpiryDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && portfolio) {
      setExpiryDate(portfolio.expiryDate?.slice(0, 10) || addDaysFrom(null, 30));
      setReason('');
    }
  }, [open, portfolio]);

  if (!portfolio) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expiryDate) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ portfolio: PortfolioConfig }>(`/portfolios/${portfolio.id}/expiry`, {
        method: 'PATCH',
        body: JSON.stringify({ expiryDate, reason: reason.trim() || undefined }),
      });
      addToast({
        title: `Expiry updated for "${portfolio.name}"`,
        description: `New expiry: ${formatDdmmyyyy(expiryDate)} 23:59 IST`,
        variant: 'success',
      });
      onUpdated(res.portfolio);
      onClose();
    } catch (err) {
      addToast({
        title: 'Failed to update expiry',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title={`Edit Data Expiry — ${portfolio.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3 text-xs">
        <div className="rounded-lg border border-border bg-bg-app p-3">
          <p className="flex items-center gap-1.5 text-text-muted">
            <Calendar className="h-3.5 w-3.5 text-accent" />
            Current Expiry: <strong className="text-text-main">{formatDdmmyyyy(portfolio.expiryDate)}</strong>
            {portfolio.isExpired ? (
              <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">EXPIRED</span>
            ) : null}
          </p>
        </div>

        <div>
          <label className="mb-1 block font-medium">Quick Extend</label>
          <div className="flex flex-wrap gap-2">
            {[15, 30, 60, 90].map((d) => {
              const nextDate = addDaysFrom(portfolio.expiryDate, d);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setExpiryDate(nextDate)}
                  className="rounded-full border border-border bg-bg-surface px-2.5 py-1 text-[11px] font-medium hover:bg-bg-app"
                >
                  +{d} days ({formatDdmmyyyy(nextDate)})
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block font-medium">New Expiry Date (IST) *</label>
          <input
            type="date"
            required
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-bg-surface px-3"
          />
          <p className="mt-1 text-[11px] text-text-muted">
            Selected: <strong>{formatDdmmyyyy(expiryDate)}</strong>. Extending an expired portfolio restores Employee &amp; Agency access immediately.
          </p>
        </div>

        <div>
          <label className="mb-1 block font-medium">Reason / Audit Note</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Client campaign extended by 30 days"
            className="h-9 w-full rounded-lg border border-border bg-bg-surface px-3"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save Expiry Date'}</Button>
        </div>
      </form>
    </ModalShell>
  );
}
