import { mockDb } from '../data/mockDb.ts';
import { AuthedRequest } from '../middleware/auth.ts';
import { Account, Role } from '../types.ts';

export type CanonicalRole = 'SUPER_ADMIN' | 'AGENCY_ADMIN' | 'EMPLOYEE';

export function resolveCanonicalRole(role?: Role | string): CanonicalRole {
  if (role === 'Super Admin') return 'SUPER_ADMIN';
  if (role === 'Agency Admin' || role === 'Admin' || role === 'Manager') return 'AGENCY_ADMIN';
  return 'EMPLOYEE';
}

export function getActorContext(req: AuthedRequest): {
  userId: string;
  userName: string;
  role: Role;
  canonicalRole: CanonicalRole;
  agencyId: string | null;
} {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  const role = user?.role || req.user?.role || 'Employee';
  const canonicalRole = resolveCanonicalRole(role);
  const agencyId = canonicalRole === 'SUPER_ADMIN' ? null : (user?.agencyId ?? req.user?.agencyId ?? null);
  return {
    userId: req.user?.sub || '',
    userName: user?.name || req.user?.name || 'User',
    role,
    canonicalRole,
    agencyId,
  };
}

export function isAccountAssignedToEmployee(account: Account, userId: string, userName: string): boolean {
  if (!userId && !userName) return false;
  return (
    account.agentId === userId ||
    account.fosId === userId ||
    (Boolean(userName) && (account.agentName === userName || account.fosName === userName))
  );
}

export function maskAccountNumberValue(val: string, mode: 'show' | 'mask' | 'hide' = 'mask'): string {
  const clean = String(val || '').trim();
  if (!clean || mode === 'show') return clean;
  if (mode === 'hide') return 'HIDDEN';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskMobileValue(val: string, mode: 'show' | 'mask' | 'hide' = 'mask'): string {
  const clean = String(val || '').trim();
  if (!clean || mode === 'show') return clean;
  if (mode === 'hide') return 'HIDDEN';
  if (clean.length <= 4) return 'XXXX';
  return `${clean.slice(0, Math.min(2, clean.length - 4))}${'X'.repeat(Math.max(4, clean.length - 6))}${clean.slice(-4)}`;
}

export function maskEmailAddress(val: string, mode: 'show' | 'mask' | 'hide' = 'mask'): string {
  const clean = String(val || '').trim();
  if (!clean || mode === 'show') return clean;
  if (mode === 'hide') return 'HIDDEN';
  const at = clean.indexOf('@');
  if (at <= 0) return '***';
  return `${clean[0]}***${clean.slice(at)}`;
}

export function neutralizeSpreadsheetFormula(val: unknown): string {
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function getAgencyTimezone(agencyId?: string | null): string {
  if (agencyId) {
    const cfg = mockDb.agencySettings.find((s) => s.agencyId === agencyId);
    if (cfg?.timezone) return cfg.timezone;
  }
  return 'Asia/Kolkata';
}

export function toDateInTimezone(isoOrDate: string | Date, timeZone = 'Asia/Kolkata'): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function getLocalDayRangeBounds(
  fromDate: string,
  toDate: string,
  timeZone = 'Asia/Kolkata',
): { startMs: number; endExclusiveMs: number } {
  // Compute UTC timestamps corresponding to local midnight of fromDate and day after toDate.
  // For Asia/Kolkata (+05:30) and standard IANA timezones:
  const probeStart = new Date(`${fromDate}T00:00:00Z`);
  const probeEnd = new Date(`${toDate}T00:00:00Z`);
  const getOffsetMs = (date: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+05:30';
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(tzName);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    const hrs = Number(m[2] || 0);
    const mins = Number(m[3] || 0);
    return sign * (hrs * 60 + mins) * 60_000;
  };
  const startMs = probeStart.getTime() - getOffsetMs(probeStart);
  const endExclusiveMs = probeEnd.getTime() + 86_400_000 - getOffsetMs(probeEnd);
  return { startMs, endExclusiveMs };
}
