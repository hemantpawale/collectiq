import { mockDb } from '../data/mockDb.ts';
import { Account, Role, VisibilityMode } from '../types.ts';

export function mapRoleToVisibilityColumn(role?: Role): string {
  if (!role) return 'Agent';
  if (role === 'Super Admin' || role === 'Agency Admin' || role === 'Admin') return 'Admin';
  if (role === 'Manager') return 'Manager';
  return 'Agent';
}

export function maskPhoneValue(val: string): string {
  const clean = String(val || '').trim();
  if (!clean) return clean;
  if (clean.length <= 4) return 'XXXX';
  const prefix = clean.slice(0, Math.min(2, clean.length - 3));
  const suffix = clean.slice(-3);
  return `${prefix}${'X'.repeat(Math.max(3, clean.length - prefix.length - suffix.length))}${suffix}`;
}

export function maskEmailValue(val: string): string {
  const clean = String(val || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '***' : '';
  return `${clean[0]}***${clean.slice(at)}`;
}

export function resolveFieldVisibility(
  fieldName: string,
  role?: Role,
  portfolioId?: string | null,
): VisibilityMode {
  if (role === 'Super Admin') return 'show';
  const colRole = mapRoleToVisibilityColumn(role);
  if (portfolioId) {
    const specific = mockDb.dataVisibilityRules.find(
      (r) =>
        r.roleOrUser === colRole &&
        r.fieldName === fieldName &&
        r.portfolioId === portfolioId,
    );
    if (specific) return specific.visibility;
  }
  const globalRule = mockDb.dataVisibilityRules.find(
    (r) =>
      r.roleOrUser === colRole &&
      r.fieldName === fieldName &&
      !r.portfolioId,
  );
  return globalRule?.visibility || 'show';
}

export function applyDataVisibilityToAccount(account: Account, role?: Role): Account {
  if (role === 'Super Admin') return account;
  const pid = account.portfolioId || null;
  const copy: Account = { ...account };

  const mobileVis = resolveFieldVisibility('mobile', role, pid);
  if (mobileVis === 'hide') copy.phone = '';
  else if (mobileVis === 'mask') copy.phone = maskPhoneValue(copy.phone);

  const altVis = resolveFieldVisibility('alt_mobile', role, pid);
  if (altVis === 'hide') copy.altPhone = '';
  else if (altVis === 'mask') copy.altPhone = maskPhoneValue(copy.altPhone);

  const emailVis = resolveFieldVisibility('email', role, pid);
  if (emailVis === 'hide') copy.email = '';
  else if (emailVis === 'mask') copy.email = maskEmailValue(copy.email);

  const addrVis = resolveFieldVisibility('address', role, pid);
  if (addrVis === 'hide') copy.address = '';
  else if (addrVis === 'mask') copy.address = '*** (Masked)';

  const outVis = resolveFieldVisibility('outstanding_amount', role, pid);
  if (outVis === 'hide' || outVis === 'mask') copy.principalAmount = 0;

  const dueVis = resolveFieldVisibility('due_amount', role, pid);
  if (dueVis === 'hide' || dueVis === 'mask') copy.overdueAmount = 0;

  return copy;
}

export function isPortfolioArchived(portfolioId?: string | null): boolean {
  if (!portfolioId) return false;
  const p = mockDb.portfolios.find((pf) => pf.id === portfolioId);
  return p?.status === 'Archived';
}

export function recordAuditLog(params: {
  userId: string;
  userName?: string;
  action: string;
  entity: string;
  entityId: string;
  detailsJson?: Record<string, unknown>;
}): void {
  mockDb.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: params.userId,
    userName: params.userName,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    detailsJson: params.detailsJson || {},
    createdAt: new Date().toISOString(),
  });
  if (mockDb.auditLogs.length > 5000) {
    mockDb.auditLogs.length = 5000;
  }
}
