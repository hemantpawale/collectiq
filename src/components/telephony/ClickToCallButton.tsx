import { Phone } from 'lucide-react';
import { useTelephonyStore } from '@/store/useTelephonyStore';

export function maskDisplayPhone(phone: string): string {
  const clean = String(phone || '').trim();
  if (!clean) return '••••';
  if (/[X•*]/i.test(clean)) return clean;
  const digits = clean.replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  const last4 = digits.slice(-4);
  const prefix = clean.startsWith('+') ? clean.slice(0, 3) : '';
  return `${prefix} ••••• ${last4}`.trim();
}

export function ClickToCallButton({
  phone,
  accountId,
  contactType = 'primary',
  masked = true,
  compact = false,
  disabled = false,
}: {
  phone: string;
  accountId?: string;
  contactType?: 'primary' | 'alt';
  masked?: boolean;
  compact?: boolean;
  disabled?: boolean;
}) {
  const dialOutbound = useTelephonyStore((s) => s.dialOutbound);
  const display = masked ? maskDisplayPhone(phone) : phone;

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        void dialOutbound({
          to: accountId ? undefined : phone,
          accountId,
          contactType,
        }).catch(() => {});
      }}
      title={`Call ${display}`}
      aria-label={`Call ${display}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
    >
      <Phone className="h-3 w-3 shrink-0" />
      {!compact && <span>{display}</span>}
    </button>
  );
}
