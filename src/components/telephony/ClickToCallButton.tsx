import { Phone } from 'lucide-react';
import { useTelephonyStore } from '@/store/useTelephonyStore';

export function maskDisplayPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  const last4 = digits.slice(-4);
  const prefix = phone.startsWith('+') ? phone.slice(0, 3) : '';
  return `${prefix} ••••• ${last4}`.trim();
}

export function ClickToCallButton({
  phone,
  accountId,
  masked = true,
  compact = false,
}: {
  phone: string;
  accountId?: string;
  masked?: boolean;
  compact?: boolean;
}) {
  const dialOutbound = useTelephonyStore((s) => s.dialOutbound);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void dialOutbound({ to: phone, accountId }).catch(() => {});
      }}
      title={`Call ${masked ? maskDisplayPhone(phone) : phone}`}
      aria-label={`Call ${masked ? maskDisplayPhone(phone) : phone}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
    >
      <Phone className="h-3 w-3 shrink-0" />
      {!compact && <span>{masked ? maskDisplayPhone(phone) : phone}</span>}
    </button>
  );
}
