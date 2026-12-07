import { mockDb } from '../data/mockDb.ts';
import {
  Account,
  DataGrant,
  PolicyRoleKey,
  Role,
} from '../types.ts';

export interface PolicyActor {
  sub: string;
  email: string;
  role: Role | string;
  name: string;
  agencyId: string | null;
}

export function resolvePolicyRole(role?: string | null): PolicyRoleKey {
  if (role === 'Super Admin' || role === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (role === 'Admin' || role === 'Manager' || role === 'ADMIN') return 'ADMIN';
  if (role === 'Agency Admin' || role === 'AGENCY') return 'AGENCY';
  return 'EMPLOYEE';
}

export function getIstNow(): Date {
  // Shift UTC by +05:30 to read Asia/Kolkata calendar components reliably
  return new Date(Date.now() + 330 * 60 * 1000);
}

export function getIstDateStr(d: Date = new Date()): string {
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function formatDdmmyyyy(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

export function getCurrentMonthBoundsIST(): { dateFrom: string; dateTo: string } {
  const ist = getIstNow();
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  const first = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  return { dateFrom: first, dateTo: last };
}

export function getRollingWindowBoundsIST(months: number): { dateFrom: string; dateTo: string } {
  const safeMonths = Math.max(1, months || 6);
  const ist = getIstNow();
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  // Rolling window: current month + previous (N - 1) months
  const first = new Date(Date.UTC(y, m - (safeMonths - 1), 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  return { dateFrom: first, dateTo: last };
}

export function getAccountAllocationDate(acc: Account): string {
  if (acc.allocationDate && /^\d{4}-\d{2}-\d{2}/.test(acc.allocationDate)) {
    return acc.allocationDate.slice(0, 10);
  }
  if (acc.allocationFrom && /^\d{4}-\d{2}-\d{2}/.test(acc.allocationFrom)) {
    return acc.allocationFrom.slice(0, 10);
  }
  if (acc.createdAt && /^\d{4}-\d{2}-\d{2}/.test(acc.createdAt)) {
    return acc.createdAt.slice(0, 10);
  }
  return getIstDateStr();
}

export function getActiveGrantsForActor(actor: PolicyActor): DataGrant[] {
  const nowIso = new Date().toISOString();
  const policyRole = resolvePolicyRole(actor.role);
  return mockDb.dataGrants.filter((g) => {
    if (g.revokedAt) return false;
    if (g.expiresAt && g.expiresAt <= nowIso) return false;
    if (policyRole === 'AGENCY' && actor.agencyId) {
      return g.grantedToAgencyId === actor.agencyId;
    }
    if (policyRole === 'ADMIN') {
      return g.grantedToUserId === actor.sub || (actor.agencyId && g.grantedToAgencyId === actor.agencyId);
    }
    return false;
  });
}

export function expireStaleGrantsAndRequests(): void {
  const nowIso = new Date().toISOString();
  for (const grant of mockDb.dataGrants) {
    if (!grant.revokedAt && grant.expiresAt <= nowIso && grant.requestId) {
      const req = mockDb.dataRequests.find((r) => r.id === grant.requestId);
      if (req && req.status === 'APPROVED') {
        req.status = 'EXPIRED';
      }
    }
  }
}

export function getConfiguredWindow(
  agencyId: string | null,
  portfolioId?: string | null,
): { dateFrom: string; dateTo: string; locked: boolean } | null {
  const candidates = mockDb.allocationWindows.filter((w) => {
    if (w.scope === 'AGENCY' && agencyId && w.scopeId === agencyId) return true;
    if (w.scope === 'PORTFOLIO' && portfolioId && w.scopeId === portfolioId) return true;
    if (w.scope === 'GLOBAL') return true;
    return false;
  });
  if (candidates.length === 0) return null;
  const agencyWin = candidates.find((c) => c.scope === 'AGENCY');
  if (agencyWin) return agencyWin;
  const portWin = candidates.find((c) => c.scope === 'PORTFOLIO');
  if (portWin) return portWin;
  return candidates[0];
}

export interface WindowResolution {
  allowed: boolean;
  error?: string;
  effectiveFrom: string;
  effectiveTo: string;
  minAllowedFrom: string | null;
  maxAllowedTo: string | null;
  bannerText: string;
  locked: boolean;
}

export function resolveEffectiveWindow(
  actor: PolicyActor,
  requestedFrom?: string | null,
  requestedTo?: string | null,
  portfolioId?: string | null,
  includeGranted = false,
): WindowResolution {
  const roleKey = resolvePolicyRole(actor.role);
  const maxMonths = mockDb.allocationPermissions.maxMonthsAgency || 6;

  if (roleKey === 'EMPLOYEE') {
    const cur = getCurrentMonthBoundsIST();
    if (
      (requestedFrom && requestedFrom < cur.dateFrom) ||
      (requestedTo && requestedTo > cur.dateTo)
    ) {
      return {
        allowed: false,
        error: `Employees can only view current calendar month allocations (${formatDdmmyyyy(cur.dateFrom)} → ${formatDdmmyyyy(cur.dateTo)}).`,
        effectiveFrom: cur.dateFrom,
        effectiveTo: cur.dateTo,
        minAllowedFrom: cur.dateFrom,
        maxAllowedTo: cur.dateTo,
        bannerText: `Showing ${formatDdmmyyyy(cur.dateFrom)} → ${formatDdmmyyyy(cur.dateTo)} (Current month only)`,
        locked: true,
      };
    }
    const ef = requestedFrom && requestedFrom >= cur.dateFrom ? requestedFrom : cur.dateFrom;
    const et = requestedTo && requestedTo <= cur.dateTo ? requestedTo : cur.dateTo;
    return {
      allowed: true,
      effectiveFrom: ef,
      effectiveTo: et,
      minAllowedFrom: cur.dateFrom,
      maxAllowedTo: cur.dateTo,
      bannerText: `Showing ${formatDdmmyyyy(ef)} → ${formatDdmmyyyy(et)} (Current month only)`,
      locked: true,
    };
  }

  if (roleKey === 'AGENCY') {
    const rolling = getRollingWindowBoundsIST(maxMonths);
    const adminWin = getConfiguredWindow(actor.agencyId, portfolioId);
    const minFrom =
      adminWin && adminWin.dateFrom > rolling.dateFrom ? adminWin.dateFrom : rolling.dateFrom;
    const maxTo =
      adminWin && adminWin.dateTo < rolling.dateTo ? adminWin.dateTo : rolling.dateTo;

    const reqF = requestedFrom || minFrom;
    const reqT = requestedTo || maxTo;

    if (reqF < rolling.dateFrom && !includeGranted) {
      return {
        allowed: false,
        error: `6-month rolling limit applied: cannot query before ${formatDdmmyyyy(rolling.dateFrom)}. Enable "Include granted archived data" or click "Request Older Data".`,
        effectiveFrom: minFrom,
        effectiveTo: maxTo,
        minAllowedFrom: rolling.dateFrom,
        maxAllowedTo: rolling.dateTo,
        bannerText: `Showing ${formatDdmmyyyy(minFrom)} → ${formatDdmmyyyy(maxTo)} (${maxMonths}-month limit applied)`,
        locked: Boolean(adminWin?.locked),
      };
    }

    if (adminWin?.locked && (reqF < adminWin.dateFrom || reqT > adminWin.dateTo) && !includeGranted) {
      return {
        allowed: false,
        error: `Admin locked allocation window to ${formatDdmmyyyy(adminWin.dateFrom)} → ${formatDdmmyyyy(adminWin.dateTo)}.`,
        effectiveFrom: adminWin.dateFrom,
        effectiveTo: adminWin.dateTo,
        minAllowedFrom: rolling.dateFrom,
        maxAllowedTo: rolling.dateTo,
        bannerText: `Showing ${formatDdmmyyyy(adminWin.dateFrom)} → ${formatDdmmyyyy(adminWin.dateTo)} (Locked by Admin)`,
        locked: true,
      };
    }

    const ef = includeGranted ? reqF : reqF < minFrom ? minFrom : reqF;
    const et = reqT > maxTo ? maxTo : reqT;
    return {
      allowed: true,
      effectiveFrom: ef,
      effectiveTo: et,
      minAllowedFrom: rolling.dateFrom,
      maxAllowedTo: rolling.dateTo,
      bannerText: `Showing ${formatDdmmyyyy(ef)} → ${formatDdmmyyyy(et)} (${maxMonths}-month limit applied${includeGranted ? ' + active grants' : ''})`,
      locked: Boolean(adminWin?.locked),
    };
  }

  // ADMIN & SUPER_ADMIN: unrestricted months
  const ef = requestedFrom || '2000-01-01';
  const et = requestedTo || '2099-12-31';
  const displayFrom = requestedFrom ? formatDdmmyyyy(requestedFrom) : 'All Dates';
  const displayTo = requestedTo ? formatDdmmyyyy(requestedTo) : 'Present';
  return {
    allowed: true,
    effectiveFrom: ef,
    effectiveTo: et,
    minAllowedFrom: null,
    maxAllowedTo: null,
    bannerText: `Showing ${displayFrom} → ${displayTo} (Full historical access)`,
    locked: false,
  };
}

export function maskMobile(phone: string): string {
  const clean = (phone || '').trim();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}

export interface AllocationQueryFilters {
  portfolioId?: string;
  campaign?: string;
  agencyId?: string;
  dateFrom?: string;
  dateTo?: string;
  assignedTo?: string;
  status?: string;
  bucket?: string;
  dpdMin?: number;
  dpdMax?: number;
  overdueMin?: number;
  overdueMax?: number;
  cityState?: string;
  disposition?: string;
  ptpFrom?: string;
  ptpTo?: string;
  feedbackStatus?: 'given' | 'not_given' | '';
  uploadBatchId?: string;
  includeGranted?: boolean;
  includeDeleted?: boolean;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface ScopedAllocationRow extends Account {
  allocationDate: string;
  isGranted: boolean;
  grantAccessMode?: 'VIEW_ONLY' | 'VIEW_EXPORT';
  feedbackCount: number;
  latestFeedback?: {
    disposition: string;
    remarks: string;
    createdAt: string;
    employeeName: string;
  } | null;
}

export function queryScopedAllocations(
  actor: PolicyActor,
  filters: AllocationQueryFilters,
): {
  error?: string;
  statusCode?: number;
  items: ScopedAllocationRow[];
  total: number;
  page: number;
  totalPages: number;
  windowInfo: WindowResolution;
  activeGrantsCount: number;
} {
  expireStaleGrantsAndRequests();
  const roleKey = resolvePolicyRole(actor.role);
  const portfolioFilter = filters.portfolioId || filters.campaign || undefined;
  const includeGranted = Boolean(filters.includeGranted);

  const windowInfo = resolveEffectiveWindow(
    actor,
    filters.dateFrom,
    filters.dateTo,
    portfolioFilter,
    includeGranted,
  );
  if (!windowInfo.allowed) {
    return {
      error: windowInfo.error,
      statusCode: 403,
      items: [],
      total: 0,
      page: 1,
      totalPages: 1,
      windowInfo,
      activeGrantsCount: 0,
    };
  }

  const activeGrants = getActiveGrantsForActor(actor);
  const feedbackByAcc = new Map<string, typeof mockDb.allocationFeedback>();
  for (const fb of mockDb.allocationFeedback) {
    const arr = feedbackByAcc.get(fb.allocationId) || [];
    arr.push(fb);
    feedbackByAcc.set(fb.allocationId, arr);
  }

  const shouldMask =
    (roleKey === 'EMPLOYEE' && mockDb.allocationPermissions.maskSensitiveForEmployee) ||
    (roleKey === 'AGENCY' && mockDb.allocationPermissions.maskSensitiveForAgency);

  const rows: ScopedAllocationRow[] = [];
  for (const acc of mockDb.accounts) {
    // 1. Soft-delete filter
    if (acc.deletedAt && !(roleKey === 'SUPER_ADMIN' && filters.includeDeleted)) {
      continue;
    }

    // 2. Role & Agency isolation
    if (roleKey === 'AGENCY') {
      if (!actor.agencyId || acc.agencyId !== actor.agencyId) continue;
    } else if (roleKey === 'EMPLOYEE') {
      if (actor.agencyId && acc.agencyId !== actor.agencyId) continue;
      const isAssigned =
        acc.agentId === actor.sub ||
        acc.fosId === actor.sub ||
        acc.agentName === actor.name ||
        acc.fosName === actor.name;
      if (!isAssigned) continue;
    } else if ((roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && filters.agencyId) {
      if (acc.agencyId !== filters.agencyId) continue;
    }

    // 3. Window & Grant check
    const allocDate = getAccountAllocationDate(acc);
    let isGranted = false;
    let grantAccessMode: 'VIEW_ONLY' | 'VIEW_EXPORT' | undefined;

    if (roleKey === 'AGENCY') {
      const rollingMin = windowInfo.minAllowedFrom || '1900-01-01';
      const inRollingWindow =
        allocDate >= rollingMin &&
        allocDate >= windowInfo.effectiveFrom &&
        allocDate <= windowInfo.effectiveTo;

      if (!inRollingWindow) {
        if (!includeGranted) continue;
        const matchingGrant = activeGrants.find(
          (g) =>
            (!g.portfolioId || g.portfolioId === acc.portfolioId) &&
            allocDate >= g.dateFrom &&
            allocDate <= g.dateTo &&
            allocDate >= windowInfo.effectiveFrom &&
            allocDate <= windowInfo.effectiveTo,
        );
        if (!matchingGrant) continue;
        isGranted = true;
        grantAccessMode = matchingGrant.accessMode;
      }
    } else {
      if (allocDate < windowInfo.effectiveFrom || allocDate > windowInfo.effectiveTo) {
        continue;
      }
    }

    // 4. UI Filters
    if (portfolioFilter && portfolioFilter !== 'All' && acc.portfolioId !== portfolioFilter && acc.campaign !== portfolioFilter) {
      continue;
    }
    if (filters.assignedTo && acc.agentId !== filters.assignedTo && acc.fosId !== filters.assignedTo) {
      continue;
    }
    if (filters.status && acc.status !== filters.status) continue;
    if (filters.bucket && acc.bucket !== filters.bucket) continue;
    if (typeof filters.dpdMin === 'number' && acc.dpd < filters.dpdMin) continue;
    if (typeof filters.dpdMax === 'number' && acc.dpd > filters.dpdMax) continue;
    if (typeof filters.overdueMin === 'number' && acc.overdueAmount < filters.overdueMin) continue;
    if (typeof filters.overdueMax === 'number' && acc.overdueAmount > filters.overdueMax) continue;
    if (filters.cityState) {
      const cs = filters.cityState.toLowerCase();
      if (!(acc.city || '').toLowerCase().includes(cs) && !(acc.state || '').toLowerCase().includes(cs)) {
        continue;
      }
    }
    if (filters.disposition && acc.disposition !== filters.disposition) continue;
    if (filters.uploadBatchId && acc.uploadBatchId !== filters.uploadBatchId) continue;

    const fbs = feedbackByAcc.get(acc.id) || [];
    if (filters.feedbackStatus === 'given' && fbs.length === 0) continue;
    if (filters.feedbackStatus === 'not_given' && fbs.length > 0) continue;

    if (filters.ptpFrom || filters.ptpTo) {
      const nextFollow = (acc.nextFollowUpAt || '').slice(0, 10);
      if (!nextFollow) continue;
      if (filters.ptpFrom && nextFollow < filters.ptpFrom) continue;
      if (filters.ptpTo && nextFollow > filters.ptpTo) continue;
    }

    if (filters.search) {
      const q = filters.search.trim().toLowerCase();
      const hit =
        acc.accountNumber.toLowerCase().includes(q) ||
        acc.customerName.toLowerCase().includes(q) ||
        (acc.phone || '').toLowerCase().includes(q) ||
        (acc.city || '').toLowerCase().includes(q);
      if (!hit) continue;
    }

    const latest = fbs[fbs.length - 1] || null;
    rows.push({
      ...acc,
      phone: shouldMask ? maskMobile(acc.phone) : acc.phone,
      altPhone: shouldMask && acc.altPhone ? maskMobile(acc.altPhone) : acc.altPhone,
      allocationDate: allocDate,
      isGranted,
      grantAccessMode,
      feedbackCount: fbs.length,
      latestFeedback: latest
        ? {
            disposition: latest.disposition,
            remarks: latest.remarks,
            createdAt: latest.createdAt,
            employeeName: latest.employeeName,
          }
        : null,
    });
  }

  // Sort
  const sortBy = filters.sortBy || 'allocationDate';
  const dir = filters.sortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const va = (a as unknown as Record<string, unknown>)[sortBy];
    const vb = (b as unknown as Record<string, unknown>)[sortBy];
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va || '').localeCompare(String(vb || '')) * dir;
  });

  const total = rows.length;
  const pageSize = Math.min(200, Math.max(1, filters.pageSize || 15));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, filters.page || 1));
  const start = (page - 1) * pageSize;

  return {
    items: rows.slice(start, start + pageSize),
    total,
    page,
    totalPages,
    windowInfo,
    activeGrantsCount: activeGrants.length,
  };
}

export function recordAllocationAudit(opts: {
  actor: PolicyActor;
  action: string;
  entity: string;
  entityId: string;
  beforeJson?: Record<string, unknown> | null;
  afterJson?: Record<string, unknown> | null;
  ip?: string | null;
  detailsJson?: Record<string, unknown>;
}): void {
  mockDb.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: opts.actor.sub,
    userName: opts.actor.name,
    role: opts.actor.role as Role,
    action: opts.action,
    entity: opts.entity,
    entityId: opts.entityId,
    beforeJson: opts.beforeJson || null,
    afterJson: opts.afterJson || null,
    ip: opts.ip || null,
    detailsJson: opts.detailsJson || {},
    createdAt: new Date().toISOString(),
  });
  if (mockDb.auditLogs.length > 5000) {
    mockDb.auditLogs.length = 5000;
  }
}
