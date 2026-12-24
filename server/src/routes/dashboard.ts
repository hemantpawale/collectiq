import { Router } from 'express';
import { mockDb } from '../data/mockDb.ts';
import { authenticate, AuthedRequest, sanitizeString } from '../middleware/auth.ts';
import { telephonyStore } from '../telephony/store.ts';
import { Account } from '../types.ts';
import { applyDataVisibilityToAccount, isPortfolioArchived } from '../utils/dataVisibility.ts';
import { isAccountAssignedToEmployee, resolveCanonicalRole } from '../services/rbacPolicy.ts';

const router = Router();

function getScopedAgencyId(req: AuthedRequest): string | null {
  return req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
}

function belongsToAgency(item: { agencyId?: string | null }, agencyId: string | null): boolean {
  if (!agencyId) return true;
  return (item.agencyId || 'ag-1') === agencyId;
}

function parseCsvParam(val: unknown): string[] {
  if (typeof val !== 'string' || !val.trim()) return [];
  return val
    .split(',')
    .map((s) => sanitizeString(s))
    .filter(Boolean);
}

export function filterAccounts(
  query: Record<string, unknown>,
  agencyId?: string | null,
  callerScope?: { userId: string; userName: string } | null,
): Account[] {
  const period = sanitizeString(query.period) || 'today';
  const sources = parseCsvParam(query.source);
  const campaigns = parseCsvParam(query.campaign);
  const groups = parseCsvParam(query.group);
  const buckets = parseCsvParam(query.bucket);
  const tcls = parseCsvParam(query.tcl);
  const fosList = parseCsvParam(query.fos);
  const disposition = sanitizeString(query.disposition || query.type).toUpperCase();
  const vintage = sanitizeString(query.vintage);
  const search = sanitizeString(query.search).toLowerCase();
  const startDate = sanitizeString(query.startDate || query.from);
  const endDate = sanitizeString(query.endDate || query.to);
  const todayStr = new Date().toISOString().slice(0, 10);

  return mockDb.accounts.filter((acc) => {
    if (acc.deletedAt) return false;
    if (isPortfolioArchived(acc.portfolioId)) return false;
    if (agencyId && (acc.agencyId || 'ag-1') !== agencyId) return false;
    if (callerScope && !isAccountAssignedToEmployee(acc, callerScope.userId, callerScope.userName)) {
      return false;
    }
    const contactDate = acc.lastContactedAt.slice(0, 10);
    if (startDate && contactDate < startDate) return false;
    if (endDate && contactDate > endDate) return false;
    if (!startDate && !endDate && period === 'today' && contactDate !== todayStr) return false;
    if (sources.length && !sources.includes(acc.source)) return false;
    if (campaigns.length && !campaigns.includes(acc.campaign)) return false;
    if (groups.length && !groups.includes(acc.group)) return false;
    if (buckets.length && !buckets.includes(acc.bucket)) return false;
    if (tcls.length && !tcls.includes(acc.tcl)) return false;
    if (fosList.length && !fosList.includes(acc.fosName)) return false;
    if (disposition && acc.disposition !== disposition) return false;
    if (vintage && acc.vintage !== vintage) return false;
    if (search) {
      const hay = `${acc.accountNumber} ${acc.customerName} ${acc.crNumber} ${acc.phone} ${acc.city} ${acc.agentName}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

router.get('/', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = getScopedAgencyId(req);
  const canonical = resolveCanonicalRole(req.user?.role);
  const callerScope =
    canonical === 'EMPLOYEE' && req.user
      ? { userId: req.user.sub, userName: req.user.name || '' }
      : null;
  const filtered = filterAccounts(req.query as Record<string, unknown>, userAgencyId, callerScope);
  const hasAccounts = filtered.length > 0;

  const countByDisp = (code: string) =>
    filtered.filter((a) => a.disposition === code).length;
  const amountByDisp = (code: string) =>
    filtered
      .filter((a) => a.disposition === code)
      .reduce((s, a) => s + a.overdueAmount, 0);

  const kpis = {
    ptp: {
      key: 'PTP',
      label: 'Promise to Pay',
      count: countByDisp('PTP'),
      amount: amountByDisp('PTP'),
      deltaPct: hasAccounts ? 8.4 : 0,
      sparkline: hasAccounts ? [22, 28, 25, 34, 31, 39, countByDisp('PTP')] : [0, 0, 0, 0, 0, 0, 0],
    },
    cbk: {
      key: 'CBK',
      label: 'Callback',
      count: countByDisp('CBK'),
      amount: amountByDisp('CBK'),
      deltaPct: hasAccounts ? 4.2 : 0,
      sparkline: hasAccounts ? [18, 16, 21, 19, 24, 23, countByDisp('CBK')] : [0, 0, 0, 0, 0, 0, 0],
    },
    bptp: {
      key: 'BPTP',
      label: 'Broken PTP',
      count: countByDisp('BPTP'),
      amount: amountByDisp('BPTP'),
      deltaPct: hasAccounts ? -3.1 : 0,
      sparkline: hasAccounts ? [14, 15, 13, 12, 11, 10, countByDisp('BPTP')] : [0, 0, 0, 0, 0, 0, 0],
    },
    lptp: {
      key: 'LPTP',
      label: 'Late PTP',
      count: countByDisp('LPTP'),
      amount: amountByDisp('LPTP'),
      deltaPct: hasAccounts ? -1.8 : 0,
      sparkline: hasAccounts ? [11, 13, 10, 12, 9, 10, countByDisp('LPTP')] : [0, 0, 0, 0, 0, 0, 0],
    },
  };

  const dpFlows = mockDb.computeDpFlows(filtered);
  const dpVintage = mockDb.computeDpVintage(filtered);

  const scopedAgents = mockDb.agents.filter((a) =>
    belongsToAgency(a as { agencyId?: string | null }, userAgencyId),
  );
  const scopedActivity = mockDb.liveActivity.filter((item) =>
    belongsToAgency(item as { agencyId?: string | null }, userAgencyId),
  );

  const activePortfolios = mockDb.portfolios.filter(
    (p) => p.status !== 'Archived' && belongsToAgency(p as { agencyId?: string | null }, userAgencyId),
  );
  const activePortfolioIds = new Set(activePortfolios.map((p) => p.id));
  const targetCollectionAmount = mockDb.portfolioValues
    .filter((v) => activePortfolioIds.has(v.portfolioId))
    .reduce((sum, v) => sum + (v.targetCollectionAmount || 0), 0);

  res.json({
    kpis,
    dpFlows,
    dpVintage,
    filterOptions: mockDb.getFilterOptions(),
    accounts: filtered.map((a) => applyDataVisibilityToAccount(a, req.user?.role)),
    totalMatched: filtered.length,
    targetCollectionAmount,
    leaderboard: [...scopedAgents].sort((a, b) => b.collectedAmount - a.collectedAmount).slice(0, 8),
    activityFeed: scopedActivity.slice(0, 12),
    badgeCounts: mockDb.getBadgeCounts(userAgencyId),
    updatedAt: new Date().toISOString(),
  });
});

router.get('/analysis', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = getScopedAgencyId(req);
  const canonical = resolveCanonicalRole(req.user?.role);
  const scopedAccounts = mockDb.accounts.filter(
    (a) =>
      !a.deletedAt &&
      belongsToAgency(a, userAgencyId) &&
      (canonical !== 'EMPLOYEE' || isAccountAssignedToEmployee(a, req.user?.sub || '', req.user?.name || '')),
  );
  const bucketRecovery =
    scopedAccounts.length === 0
      ? []
      : ['B0', 'B1', 'B2', 'B3', 'B4'].map((prefix) => {
          const items = scopedAccounts.filter((a) => (a.bucket || '').startsWith(prefix));
          const overdue = items.reduce((s, a) => s + a.overdueAmount, 0);
          const ptp = items.reduce((s, a) => s + a.ptpAmount, 0);
          return {
            bucket: prefix,
            accounts: items.length,
            overdueLakhs: Number((overdue / 100000).toFixed(2)),
            ptpLakhs: Number((ptp / 100000).toFixed(2)),
          };
        });

  const scopedCalls = telephonyStore.calls.filter(
    (c) => !userAgencyId || !c.agencyId || c.agencyId === userAgencyId,
  );
  let hourlyTrend: { hour: string; calls: number; ptp: number }[] = [];
  if (scopedCalls.length > 0) {
    const hoursMap = new Map<string, { calls: number; ptp: number }>();
    for (const c of scopedCalls) {
      const hr = `${new Date(c.startedAt).getHours().toString().padStart(2, '0')}:00`;
      const cur = hoursMap.get(hr) || { calls: 0, ptp: 0 };
      cur.calls += 1;
      if (c.disposition === 'PTP') cur.ptp += 1;
      hoursMap.set(hr, cur);
    }
    hourlyTrend = Array.from(hoursMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hour, counts]) => ({ hour, ...counts }));
  }

  res.json({ bucketRecovery, hourlyTrend });
});

export default router;
