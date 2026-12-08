import { mockDb } from '../data/mockDb.ts';
import {
  Account,
  DataGrant,
  PolicyRoleKey,
  PortfolioConfig,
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

function normalizeDateToIst(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getIstDateStr(parsed);
    }
    return trimmed.slice(0, 10);
  }
  return null;
}

export function getAccountAllocationDate(acc: Account): string {
  return (
    normalizeDateToIst(acc.allocationDate) ||
    normalizeDateToIst(acc.allocationFrom) ||
    normalizeDateToIst(acc.createdAt) ||
    getIstDateStr()
  );
}

export function getPortfolioAllocationStats(p: PortfolioConfig) {
  const matching = mockDb.accounts.filter(
    (a) =>
      !a.deletedAt &&
      (!p.agencyId || !a.agencyId || a.agencyId === p.agencyId) &&
      (a.portfolioId === p.id || a.campaign === p.code || a.campaign === p.name),
  );
  const allocatedCount = matching.filter((a) => Boolean(a.agentId || a.fosId)).length;
  return {
    accountCount: matching.length,
    allocatedCount,
    unallocatedCount: matching.length - allocatedCount,
    totalOverdue: matching.reduce((sum, a) => sum + a.overdueAmount, 0),
  };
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

export interface PortfolioExpiryState {
  expiryDate: string | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  daysLeft: number | null;
  expiryState: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED';
}

export function computePortfolioExpiryState(
  portfolio: Pick<PortfolioConfig, 'expiryDate' | 'status'>,
  refNow: Date = new Date(),
): PortfolioExpiryState {
  const todayIST = getIstDateStr(refNow);
  if (portfolio.expiryDate && /^\d{4}-\d{2}-\d{2}/.test(portfolio.expiryDate)) {
    const exp = portfolio.expiryDate.slice(0, 10);
    const diffDays = Math.floor(
      (Date.parse(`${exp}T00:00:00Z`) - Date.parse(`${todayIST}T00:00:00Z`)) / 86400_000,
    );
    if (diffDays < 0 || portfolio.status === 'EXPIRED') {
      return {
        expiryDate: exp,
        isExpired: true,
        isExpiringSoon: false,
        daysLeft: diffDays,
        expiryState: 'EXPIRED',
      };
    }
    if (diffDays <= 7) {
      return {
        expiryDate: exp,
        isExpired: false,
        isExpiringSoon: true,
        daysLeft: diffDays,
        expiryState: 'EXPIRING_SOON',
      };
    }
    return {
      expiryDate: exp,
      isExpired: false,
      isExpiringSoon: false,
      daysLeft: diffDays,
      expiryState: 'ACTIVE',
    };
  }
  const isExpired = portfolio.status === 'EXPIRED' || portfolio.status === 'Archived';
  return {
    expiryDate: null,
    isExpired,
    isExpiringSoon: false,
    daysLeft: null,
    expiryState: isExpired ? 'EXPIRED' : 'ACTIVE',
  };
}

export function findPortfolioForAccount(acc: Account): PortfolioConfig | undefined {
  if (acc.portfolioId) {
    const byId = mockDb.portfolios.find((p) => p.id === acc.portfolioId);
    if (byId) return byId;
  }
  if (acc.campaign) {
    return mockDb.portfolios.find(
      (p) =>
        (!acc.agencyId || !p.agencyId || p.agencyId === acc.agencyId) &&
        (p.code === acc.campaign || p.name === acc.campaign),
    );
  }
  return undefined;
}

export function checkPortfolioWriteAccess(
  actor: PolicyActor,
  portfolioId: string | null | undefined,
  refNow: Date = new Date(),
): { allowed: boolean; code?: string; status?: number; error?: string } {
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Employees have view-only access.' };
  }
  if (!portfolioId || roleKey === 'SUPER_ADMIN' || roleKey === 'ADMIN') {
    return { allowed: true };
  }
  const pf = mockDb.portfolios.find((p) => p.id === portfolioId && !p.deletedAt);
  if (!pf) return { allowed: true };
  if (roleKey === 'AGENCY' && actor.agencyId && pf.agencyId && pf.agencyId !== actor.agencyId) {
    return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Cross-agency access denied.' };
  }
  const exp = computePortfolioExpiryState(pf, refNow);
  if (roleKey === 'AGENCY' && exp.isExpired) {
    return {
      allowed: false,
      code: 'PORTFOLIO_EXPIRED',
      status: 409,
      error: `Portfolio "${pf.name}" expired on ${formatDdmmyyyy(exp.expiryDate || '')}. Read-only mode active; request an expiry extension from Super Admin.`,
    };
  }
  return { allowed: true };
}

export function checkAccountAccessAndExpiry(
  actor: PolicyActor,
  acc: Account,
  action: 'view' | 'edit' | 'delete' | 'feedback' | 'call',
  refNow: Date = new Date(),
): { allowed: boolean; code?: string; status?: number; error?: string } {
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'AGENCY' && (!actor.agencyId || acc.agencyId !== actor.agencyId)) {
    return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Cross-agency access denied.' };
  }
  if (roleKey === 'EMPLOYEE') {
    if (actor.agencyId && acc.agencyId !== actor.agencyId) {
      return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Cross-agency access denied.' };
    }
    const isAssigned =
      acc.agentId === actor.sub ||
      acc.fosId === actor.sub ||
      acc.agentName === actor.name ||
      acc.fosName === actor.name;
    if (!isAssigned) {
      return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Not assigned to this account.' };
    }
    if (action === 'edit' || action === 'delete') {
      return { allowed: false, code: 'FORBIDDEN_ROLE', status: 403, error: 'Employees cannot edit or delete records.' };
    }
  }

  const pf = findPortfolioForAccount(acc);
  const exp = pf ? computePortfolioExpiryState(pf, refNow) : null;
  if (exp?.isExpired) {
    if (roleKey === 'EMPLOYEE') {
      return {
        allowed: false,
        code: 'PORTFOLIO_EXPIRED',
        status: 403,
        error: `Portfolio "${pf?.name}" expired on ${formatDdmmyyyy(exp.expiryDate || '')}. Employee access is closed.`,
      };
    }
    if (roleKey === 'AGENCY' && (action === 'edit' || action === 'delete')) {
      return {
        allowed: false,
        code: 'PORTFOLIO_EXPIRED',
        status: 409,
        error: `Portfolio "${pf?.name}" expired on ${formatDdmmyyyy(exp.expiryDate || '')}. Read-only mode active.`,
      };
    }
  }
  return { allowed: true };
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
  refNow: Date = new Date(),
): {
  error?: string;
  errorCode?: string;
  statusCode?: number;
  items: ScopedAllocationRow[];
  total: number;
  page: number;
  totalPages: number;
  windowInfo: WindowResolution;
  activeGrantsCount: number;
  portfolioExpired: boolean;
  selectedPortfolio?: {
    id: string;
    name: string;
    expiryDate: string | null;
    expiryState: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED';
    daysLeft: number | null;
  } | null;
  portfolioStats?: {
    totalInPortfolio: number;
    allocatedInPortfolio: number;
    unallocatedInPortfolio: number;
  };
} {
  expireStaleGrantsAndRequests();
  const roleKey = resolvePolicyRole(actor.role);
  const portfolioFilter = filters.portfolioId || filters.campaign || undefined;
  const includeGranted = Boolean(filters.includeGranted);

  const selectedPf = portfolioFilter
    ? mockDb.portfolios.find((p) => p.id === portfolioFilter || p.code === portfolioFilter)
    : undefined;
  const selectedPfExp = selectedPf ? computePortfolioExpiryState(selectedPf, refNow) : null;

  if (roleKey === 'EMPLOYEE' && selectedPf && selectedPfExp?.isExpired) {
    const emptyWin = resolveEffectiveWindow(actor, filters.dateFrom, filters.dateTo, portfolioFilter, false);
    return {
      error: `Portfolio "${selectedPf.name}" expired on ${formatDdmmyyyy(selectedPfExp.expiryDate || '')} and is no longer accessible.`,
      errorCode: 'PORTFOLIO_EXPIRED',
      statusCode: 403,
      items: [],
      total: 0,
      page: 1,
      totalPages: 1,
      windowInfo: emptyWin,
      activeGrantsCount: 0,
      portfolioExpired: true,
      selectedPortfolio: {
        id: selectedPf.id,
        name: selectedPf.name,
        expiryDate: selectedPfExp.expiryDate,
        expiryState: selectedPfExp.expiryState,
        daysLeft: selectedPfExp.daysLeft,
      },
    };
  }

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
      errorCode: 'OUTSIDE_6_MONTH_WINDOW',
      statusCode: 403,
      items: [],
      total: 0,
      page: 1,
      totalPages: 1,
      windowInfo,
      activeGrantsCount: 0,
      portfolioExpired: Boolean(selectedPfExp?.isExpired),
      selectedPortfolio: selectedPf && selectedPfExp ? {
        id: selectedPf.id,
        name: selectedPf.name,
        expiryDate: selectedPfExp.expiryDate,
        expiryState: selectedPfExp.expiryState,
        daysLeft: selectedPfExp.daysLeft,
      } : null,
    };
  }

  if (roleKey === 'AGENCY' && selectedPfExp?.isExpired) {
    const fromMmYyyy = `${windowInfo.effectiveFrom.slice(5, 7)}-${windowInfo.effectiveFrom.slice(0, 4)}`;
    const toMmYyyy = `${windowInfo.effectiveTo.slice(5, 7)}-${windowInfo.effectiveTo.slice(0, 4)}`;
    windowInfo.bannerText = `Read-only – expired · Showing latest 6 months only (${fromMmYyyy} → ${toMmYyyy})`;
  } else if (roleKey === 'EMPLOYEE' && selectedPf && selectedPfExp?.expiryDate) {
    windowInfo.bannerText = `Data available until ${formatDdmmyyyy(selectedPfExp.expiryDate)}`;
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
      const accPf = findPortfolioForAccount(acc);
      if (accPf && computePortfolioExpiryState(accPf, refNow).isExpired) {
        continue;
      }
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

  const portfolioStats = selectedPf
    ? (() => {
        const s = getPortfolioAllocationStats(selectedPf);
        return {
          totalInPortfolio: s.accountCount,
          allocatedInPortfolio: s.allocatedCount,
          unallocatedInPortfolio: s.unallocatedCount,
        };
      })()
    : (() => {
        const scopedAccs = mockDb.accounts.filter((a) => {
          if (a.deletedAt) return false;
          if ((roleKey === 'AGENCY' || roleKey === 'EMPLOYEE') && actor.agencyId && a.agencyId !== actor.agencyId) {
            return false;
          }
          if ((roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN') && filters.agencyId && a.agencyId !== filters.agencyId) {
            return false;
          }
          return true;
        });
        const allocated = scopedAccs.filter((a) => Boolean(a.agentId || a.fosId)).length;
        return {
          totalInPortfolio: scopedAccs.length,
          allocatedInPortfolio: allocated,
          unallocatedInPortfolio: scopedAccs.length - allocated,
        };
      })();

  return {
    items: rows.slice(start, start + pageSize),
    total,
    page,
    totalPages,
    windowInfo,
    activeGrantsCount: activeGrants.length,
    portfolioExpired: Boolean(selectedPfExp?.isExpired),
    portfolioStats,
    selectedPortfolio:
      selectedPf && selectedPfExp
        ? {
            id: selectedPf.id,
            name: selectedPf.name,
            expiryDate: selectedPfExp.expiryDate,
            expiryState: selectedPfExp.expiryState,
            daysLeft: selectedPfExp.daysLeft,
          }
        : null,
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
