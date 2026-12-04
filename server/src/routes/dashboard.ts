import { Router } from 'express';
import { mockDb } from '../data/mockDb.ts';
import { authenticate, sanitizeString } from '../middleware/auth.ts';
import { Account } from '../types.ts';

const router = Router();

function parseCsvParam(val: unknown): string[] {
  if (typeof val !== 'string' || !val.trim()) return [];
  return val
    .split(',')
    .map((s) => sanitizeString(s))
    .filter(Boolean);
}

export function filterAccounts(query: Record<string, unknown>): Account[] {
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

router.get('/', authenticate, (req, res) => {
  const filtered = filterAccounts(req.query as Record<string, unknown>);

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
      deltaPct: 8.4,
      sparkline: [22, 28, 25, 34, 31, 39, countByDisp('PTP')],
    },
    cbk: {
      key: 'CBK',
      label: 'Callback',
      count: countByDisp('CBK'),
      amount: amountByDisp('CBK'),
      deltaPct: 4.2,
      sparkline: [18, 16, 21, 19, 24, 23, countByDisp('CBK')],
    },
    bptp: {
      key: 'BPTP',
      label: 'Broken PTP',
      count: countByDisp('BPTP'),
      amount: amountByDisp('BPTP'),
      deltaPct: -3.1,
      sparkline: [14, 15, 13, 12, 11, 10, countByDisp('BPTP')],
    },
    lptp: {
      key: 'LPTP',
      label: 'Late PTP',
      count: countByDisp('LPTP'),
      amount: amountByDisp('LPTP'),
      deltaPct: -1.8,
      sparkline: [11, 13, 10, 12, 9, 10, countByDisp('LPTP')],
    },
  };

  const dpFlows = mockDb.computeDpFlows(filtered);
  const dpVintage = mockDb.computeDpVintage(filtered);

  res.json({
    kpis,
    dpFlows,
    dpVintage,
    filterOptions: mockDb.getFilterOptions(),
    accounts: filtered,
    totalMatched: filtered.length,
    leaderboard: [...mockDb.agents].sort((a, b) => b.collectedAmount - a.collectedAmount).slice(0, 8),
    activityFeed: mockDb.liveActivity.slice(0, 12),
    badgeCounts: mockDb.getBadgeCounts(),
    updatedAt: new Date().toISOString(),
  });
});

router.get('/analysis', authenticate, (_req, res) => {
  const bucketRecovery = ['B0 (1-30)', 'B1 (31-60)', 'B2 (61-90)', 'B3 (91-120)', 'B4 (120+)'].map(
    (bucket) => {
      const items = mockDb.accounts.filter((a) => a.bucket === bucket);
      const overdue = items.reduce((s, a) => s + a.overdueAmount, 0);
      const ptp = items.reduce((s, a) => s + a.ptpAmount, 0);
      return {
        bucket: bucket.split(' ')[0],
        accounts: items.length,
        overdueLakhs: Number((overdue / 100000).toFixed(2)),
        ptpLakhs: Number((ptp / 100000).toFixed(2)),
      };
    },
  );

  const hourlyTrend = [
    { hour: '09:00', calls: 124, ptp: 18 },
    { hour: '10:00', calls: 198, ptp: 31 },
    { hour: '11:00', calls: 245, ptp: 42 },
    { hour: '12:00', calls: 210, ptp: 35 },
    { hour: '14:00', calls: 268, ptp: 49 },
    { hour: '15:00', calls: 290, ptp: 56 },
    { hour: '16:00', calls: 232, ptp: 38 },
    { hour: '17:00', calls: 175, ptp: 29 },
  ];

  res.json({ bucketRecovery, hourlyTrend });
});

export default router;
