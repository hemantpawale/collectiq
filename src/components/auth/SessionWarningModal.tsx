import { useEffect, useState } from 'react';
import { Clock, LogOut, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/Primitives';

interface SessionWarningModalProps {
  open: boolean;
  inactivityExpiresAt: string | null;
  busy: boolean;
  onContinue: () => void;
  onLogout: () => void;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function SessionWarningModal({
  open,
  inactivityExpiresAt,
  busy,
  onContinue,
  onLogout,
}: SessionWarningModalProps) {
  const [remainingSec, setRemainingSec] = useState(0);

  useEffect(() => {
    if (!open || !inactivityExpiresAt) return;
    const update = () => {
      const diff = Math.max(
        0,
        Math.ceil((new Date(inactivityExpiresAt).getTime() - Date.now()) / 1000),
      );
      setRemainingSec(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [open, inactivityExpiresAt]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-warning-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Clock className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 id="session-warning-title" className="text-base font-bold text-ink">
              Session expiring soon
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              You have been inactive for a while. For your security, your session will expire in{' '}
              <span className="font-mono font-semibold text-ink">
                {formatCountdown(remainingSec)}
              </span>
              .
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onLogout}
            disabled={busy}
            className="gap-1.5"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
          <Button type="button" onClick={onContinue} disabled={busy} className="gap-1.5">
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Extending...' : 'Continue Session'}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function ConnectionStatusBanner({
  disconnected,
  onRetry,
  retrying,
}: {
  disconnected: boolean;
  onRetry: () => void;
  retrying: boolean;
}) {
  if (!disconnected) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[110] flex -translate-x-1/2 items-center gap-3 rounded-full border border-amber-500/30 bg-surface/95 px-4 py-2 text-xs font-medium text-ink shadow-lg backdrop-blur"
    >
      <WifiOff className="h-4 w-4 text-amber-500" />
      <span>Connection lost. Your work is preserved locally.</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="rounded-full bg-brand px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-60"
      >
        {retrying ? 'Reconnecting...' : 'Retry'}
      </button>
    </div>
  );
}
