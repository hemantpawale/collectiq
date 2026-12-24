import { Router } from 'express';
import ExcelJS from 'exceljs';
import { mockDb } from '../data/mockDb.ts';
import { authenticate, AuthedRequest, requireActiveSubscription, sanitizeString } from '../middleware/auth.ts';
import {
  getActorContext,
  getAgencyTimezone,
  getLocalDayRangeBounds,
  neutralizeSpreadsheetFormula,
  toDateInTimezone,
} from '../services/rbacPolicy.ts';
import { telephonyStore } from '../telephony/store.ts';
import { canAccessCallRecord } from '../telephony/access.ts';

export const REPORT_TYPES = [
  'ftd',
  'flow',
  'vintage',
  'by-portfolio',
  'by-staff',
  'by-team',
  'fos',
  'agent-performance',
  'transcript',
] as const;

export type ReportV2Type = (typeof REPORT_TYPES)[number];

export const HISTORY_VIEWS = [
  { key: '01_log_history', label: '01 Log History' },
  { key: '02_call_history', label: '02 Call History' },
  { key: '03_call_history_details', label: '03 Call History Details' },
  { key: '04_dialed_responses', label: '04 Dialed Responses' },
  { key: '05_all_calls_history', label: '05 All Calls History' },
  { key: '06_incoming_sip_call', label: '06 Incoming SIP Call' },
  { key: '07_inbound_calls', label: '07 Inbound Calls' },
  { key: '08_paid_history', label: '08 Paid History' },
  { key: '09_settlement_history', label: '09 Settlement History' },
  { key: '10_ptp_history', label: '10 PTP History' },
  { key: '11_cbk_history', label: '11 CBK History' },
  { key: '12_trace_history', label: '12 Trace History' },
  { key: '13_allocation_history', label: '13 Allocation History' },
  { key: '14_user_activities', label: '14 User Activities' },
  { key: '15_dialer_history', label: '15 Dialer History' },
  { key: '16_dialer_logs', label: '16 Dialer Logs' },
  { key: '17_dialer_responses', label: '17 Dialer Responses' },
] as const;

function buildCsvBuffer(headers: string[], rows: Record<string, unknown>[]): Buffer {
  const esc = (v: unknown) => {
    const safe = neutralizeSpreadsheetFormula(v);
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };
  const lines = [
    headers.map(esc).join(','),
    ...rows.map((r) => headers.map((h) => esc(r[h] ?? '')).join(',')),
  ];
  return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
}

async function buildXlsxBuffer(sheetName: string, headers: string[], rows: Record<string, unknown>[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.addRow(headers);
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const r of rows) {
    ws.addRow(headers.map((h) => {
      const val = r[h] ?? '';
      return typeof val === 'number' ? val : neutralizeSpreadsheetFormula(val);
    }));
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function getDateDaysBetween(fromDate: string, toDate: string): string[] {
  const res: string[] = [];
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return res;
  for (let d = new Date(start); d <= end && res.length < 90; d.setUTCDate(d.getUTCDate() + 1)) {
    res.push(d.toISOString().slice(0, 10));
  }
  return res;
}

export function createReportsAndHistoryRouter(): Router {
  const router = Router();

  function computeReportRows(req: AuthedRequest): {
    error?: string;
    reportType: ReportV2Type;
    from: string;
    to: string;
    timezone: string;
    rows: Record<string, unknown>[];
  } {
    const actor = getActorContext(req);
    const tz = getAgencyTimezone(actor.agencyId);
    const today = toDateInTimezone(new Date(), tz);
    const reportType = (sanitizeString(req.query.type) || 'ftd') as ReportV2Type;
    const from = sanitizeString(req.query.from) || today;
    const to = sanitizeString(req.query.to) || today;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      return { error: 'Invalid date range: From Date must be on or before To Date.', reportType, from, to, timezone: tz, rows: [] };
    }

    const { startMs, endExclusiveMs } = getLocalDayRangeBounds(from, to, tz);
    const staffIdFilter = actor.canonicalRole === 'EMPLOYEE' ? actor.userId : sanitizeString(req.query.staffId);
    const teamFilter = sanitizeString(req.query.team);
    const campaignFilter = sanitizeString(req.query.campaign);
    const categoryFilter = sanitizeString(req.query.category);
    const portfolioIdFilter = sanitizeString(req.query.portfolioId);
    const search = sanitizeString(req.query.search).toLowerCase();

    const inRange = (iso?: string | null) => {
      if (!iso) return false;
      const ms = Date.parse(iso.length === 10 ? `${iso}T12:00:00+05:30` : iso);
      return Number.isFinite(ms) && ms >= startMs && ms < endExclusiveMs;
    };

    const scopedUsers = mockDb.users.filter((u) => {
      if (actor.agencyId && u.agencyId !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && u.id !== actor.userId) return false;
      if (staffIdFilter && u.id !== staffIdFilter) return false;
      if (teamFilter && u.team !== teamFilter) return false;
      return u.role !== 'Super Admin';
    });

    const scopedCalls = telephonyStore.calls.filter((c) => {
      if (!canAccessCallRecord(req.user, c)) return false;
      if (actor.agencyId && (c.agencyId || 'ag-1') !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && c.agentId !== actor.userId && c.agentName !== actor.userName) {
        return false;
      }
      if (staffIdFilter && c.agentId !== staffIdFilter) return false;
      if (campaignFilter && c.campaign !== campaignFilter) return false;
      return inRange(c.startedAt);
    });

    const scopedPayments = mockDb.payments.filter((p) => {
      if (p.status !== 'Cleared') return false;
      if (actor.agencyId && (p.agencyId || 'ag-1') !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && p.collectedById !== actor.userId && p.collectedBy !== actor.userName) {
        return false;
      }
      if (staffIdFilter) {
        const u = mockDb.users.find((usr) => usr.id === staffIdFilter);
        if (p.collectedById !== staffIdFilter && p.collectedBy !== u?.name) return false;
      }
      if (portfolioIdFilter && p.portfolioId !== portfolioIdFilter) return false;
      if (campaignFilter && p.campaign !== campaignFilter) return false;
      return inRange(p.paidAt);
    });

    let rows: Record<string, unknown>[] = [];

    if (reportType === 'ftd') {
      const days = getDateDaysBetween(from, to);
      const totalDays = days.length || 1;
      for (const day of days) {
        for (const u of scopedUsers) {
          const dayCalls = scopedCalls.filter(
            (c) =>
              toDateInTimezone(c.startedAt, tz) === day &&
              (c.agentId === u.id || c.agentName === u.name),
          );
          const distinctAccounts = new Set(dayCalls.map((c) => c.accountNumber || c.to).filter(Boolean));
          const dayCollected = scopedPayments
            .filter(
              (p) =>
                toDateInTimezone(p.paidAt.length === 10 ? `${p.paidAt}T12:00:00+05:30` : p.paidAt, tz) === day &&
                (p.collectedById === u.id || p.collectedBy === u.name),
            )
            .reduce((s, p) => s + p.amount, 0);
          const assignedPos = mockDb.accounts
            .filter((a) => (a.agentId === u.id || a.agentName === u.name) && (!portfolioIdFilter || a.portfolioId === portfolioIdFilter))
            .reduce((s, a) => s + (a.overdueAmount || 0), 0);
          const dailyRr = assignedPos > 0 ? `${((dayCollected / assignedPos) * 100).toFixed(2)}%` : 'N/A';
          const callIntensity =
            distinctAccounts.size > 0 ? Number((dayCalls.length / distinctAccounts.size).toFixed(2)) : 'N/A';

          const dayIdx = days.indexOf(day);
          rows.push({
            Date: day,
            'Agent Name': u.name,
            Role: u.role,
            Portfolio: portfolioIdFilter
              ? mockDb.portfolios.find((p) => p.id === portfolioIdFilter)?.name || 'Selected'
              : 'All Portfolios',
            Category: categoryFilter || 'All',
            'Total Days': totalDays,
            'Balance Days': Math.max(0, totalDays - dayIdx - 1),
            'Calls Made': dayCalls.length,
            'Called Accounts': distinctAccounts.size,
            'Daily RR': dailyRr,
            'Call Intensity': callIntensity,
          });
        }
      }
    } else if (reportType === 'flow' || reportType === 'vintage') {
      const targetCategory = reportType === 'flow' ? 'Flow' : 'Vintage';
      rows = mockDb.accounts
        .filter((a) => {
          if (actor.agencyId && (a.agencyId || 'ag-1') !== actor.agencyId) return false;
          if (actor.canonicalRole === 'EMPLOYEE' && a.agentId !== actor.userId && a.agentName !== actor.userName) {
            return false;
          }
          const cat = a.dpd >= 90 || (a.vintage && a.vintage !== '0-3M') ? 'Vintage' : 'Flow';
          if (cat !== targetCategory) return false;
          if (portfolioIdFilter && a.portfolioId !== portfolioIdFilter) return false;
          if (campaignFilter && a.campaign !== campaignFilter) return false;
          return true;
        })
        .map((a) => ({
          'Account No': a.accountNumber,
          Customer: a.customerName,
          Category: targetCategory,
          Portfolio: a.campaign,
          DPD: a.dpd,
          Bucket: a.bucket,
          'Assigned To': a.agentName || 'Unassigned',
          'Overdue ₹': a.overdueAmount,
          Disposition: a.disposition,
        }));
    } else if (reportType === 'by-portfolio') {
      const byPf = new Map<string, { portfolio: string; accounts: number; pos: number; calls: number; collected: number }>();
      for (const a of mockDb.accounts) {
        if (actor.agencyId && (a.agencyId || 'ag-1') !== actor.agencyId) continue;
        if (actor.canonicalRole === 'EMPLOYEE' && a.agentId !== actor.userId && a.agentName !== actor.userName) continue;
        const key = a.campaign || 'Unassigned';
        const cur = byPf.get(key) || { portfolio: key, accounts: 0, pos: 0, calls: 0, collected: 0 };
        cur.accounts += 1;
        cur.pos += a.overdueAmount || 0;
        byPf.set(key, cur);
      }
      for (const c of scopedCalls) {
        const key = c.campaign || 'Unassigned';
        const cur = byPf.get(key) || { portfolio: key, accounts: 0, pos: 0, calls: 0, collected: 0 };
        cur.calls += 1;
        byPf.set(key, cur);
      }
      for (const p of scopedPayments) {
        const key = p.campaign || 'Unassigned';
        const cur = byPf.get(key) || { portfolio: key, accounts: 0, pos: 0, calls: 0, collected: 0 };
        cur.collected += p.amount;
        byPf.set(key, cur);
      }
      rows = Array.from(byPf.values()).map((v) => ({
        Portfolio: v.portfolio,
        Accounts: v.accounts,
        'Overdue POS ₹': Number(v.pos.toFixed(2)),
        'Calls Made': v.calls,
        'Net Collected ₹': Number(v.collected.toFixed(2)),
      }));
    } else if (reportType === 'by-staff' || reportType === 'agent-performance') {
      rows = scopedUsers.map((u) => {
        const calls = scopedCalls.filter((c) => c.agentId === u.id || c.agentName === u.name);
        const connected = calls.filter((c) => (c.talkSeconds || c.durationSec || 0) > 0);
        const tasks = mockDb.followUpTasks.filter(
          (t) => t.assignedToId === u.id && inRange(t.createdAt),
        );
        const promises = tasks.filter((t) => t.taskType === 'PTP' || t.taskType === 'BPTP');
        const kept = promises.filter((t) => t.status === 'Completed');
        const collected = scopedPayments
          .filter((p) => p.collectedById === u.id || p.collectedBy === u.name)
          .reduce((s, p) => s + p.amount, 0);
        return {
          'Staff Name': u.name,
          Role: u.role,
          Team: u.team,
          'Call Attempts': calls.length,
          Contacts: connected.length,
          Promises: promises.length,
          'Kept Promises': kept.length,
          'Net Collections ₹': Number(collected.toFixed(2)),
        };
      });
    } else if (reportType === 'by-team') {
      const byTeam = new Map<string, { team: string; staff: number; calls: number; collected: number }>();
      for (const u of scopedUsers) {
        const cur = byTeam.get(u.team) || { team: u.team, staff: 0, calls: 0, collected: 0 };
        cur.staff += 1;
        cur.calls += scopedCalls.filter((c) => c.agentId === u.id || c.agentName === u.name).length;
        cur.collected += scopedPayments
          .filter((p) => p.collectedById === u.id || p.collectedBy === u.name)
          .reduce((s, p) => s + p.amount, 0);
        byTeam.set(u.team, cur);
      }
      rows = Array.from(byTeam.values()).map((t) => ({
        Team: t.team,
        Members: t.staff,
        'Calls Made': t.calls,
        'Net Collected ₹': Number(t.collected.toFixed(2)),
      }));
    } else if (reportType === 'fos') {
      rows = mockDb.fieldVisits
        .filter((v) => {
          if (v.isDeleted) return false;
          if (actor.agencyId && v.agencyId !== actor.agencyId) return false;
          if (actor.canonicalRole === 'EMPLOYEE' && v.employeeId !== actor.userId) return false;
          if (staffIdFilter && v.employeeId !== staffIdFilter) return false;
          return inRange(v.visitedAt);
        })
        .map((v) => ({
          'Visited At': v.visitedAt,
          'FOS Name': v.employeeName,
          'Account No': v.accountNumber,
          Customer: v.customerName,
          Status: v.customerStatus,
          'PTP Amount ₹': v.ptpAmount ?? 'N/A',
          Notes: v.feedbackNotes,
        }));
    } else if (reportType === 'transcript') {
      rows = scopedCalls.map((c) => ({
        'Call UUID': c.callUuid,
        'Started At': c.startedAt,
        Agent: c.agentName || 'Unknown',
        'Account No': c.accountNumber || 'N/A',
        Status: c.status,
        'Duration (s)': c.talkSeconds ?? c.durationSec ?? 0,
        Disposition: c.disposition || 'N/A',
        Transcript: c.wrapUpNotes ? `[Redacted Metadata] ${c.wrapUpNotes}` : 'Transcript unavailable (provider did not supply)',
      }));
    }

    if (search) {
      rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(search)));
    }

    return { reportType, from, to, timezone: tz, rows };
  }

  router.get('/reports/v2', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const result = computeReportRows(req);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      type: result.reportType,
      from: result.from,
      to: result.to,
      timezone: result.timezone,
      total: result.rows.length,
      rows: result.rows,
    });
  });

  router.get('/reports/v2/export', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const format = sanitizeString(req.query.format).toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const result = computeReportRows(req);
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    const headers = result.rows.length > 0 ? Object.keys(result.rows[0]) : ['Info'];
    const rowsToWrite = result.rows.length > 0 ? result.rows : [{ Info: 'No matching rows for selected filters' }];
    const fileName = `solvance-report-${result.reportType}-${result.from}-to-${result.to}.${format}`;

    if (format === 'xlsx') {
      const buf = await buildXlsxBuffer(result.reportType, headers, rowsToWrite);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(buf);
      return;
    }
    const csv = buildCsvBuffer(headers, rowsToWrite);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(csv);
  });

  // ── 17 HISTORY VIEWS ──────────────────────────────────────────────────────
  function computeHistoryRows(req: AuthedRequest): {
    view: string;
    rows: Record<string, unknown>[];
  } {
    const actor = getActorContext(req);
    const tz = getAgencyTimezone(actor.agencyId);
    const view = sanitizeString(req.query.view) || '01_log_history';
    const from = sanitizeString(req.query.from);
    const to = sanitizeString(req.query.to);
    const search = sanitizeString(req.query.search).toLowerCase();

    let startMs = 0;
    let endExclusiveMs = Number.MAX_SAFE_INTEGER;
    if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      const bounds = getLocalDayRangeBounds(from, to, tz);
      startMs = bounds.startMs;
      endExclusiveMs = bounds.endExclusiveMs;
    }

    const inRange = (iso?: string | null) => {
      if (!iso) return true;
      const ms = Date.parse(iso.length === 10 ? `${iso}T12:00:00+05:30` : iso);
      return !Number.isFinite(ms) || (ms >= startMs && ms < endExclusiveMs);
    };

    const scopedCalls = telephonyStore.calls.filter((c) => {
      if (!canAccessCallRecord(req.user, c)) return false;
      if (actor.agencyId && (c.agencyId || 'ag-1') !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && c.agentId !== actor.userId && c.agentName !== actor.userName) {
        return false;
      }
      return inRange(c.startedAt);
    });

    const scopedHistory = mockDb.history.filter((h) => {
      if (actor.agencyId && (h.agencyId || 'ag-1') !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && h.actor !== actor.userName) {
        const acc = mockDb.accounts.find((a) => a.accountNumber === h.accountNumber);
        if (!acc || (acc.agentId !== actor.userId && acc.agentName !== actor.userName)) return false;
      }
      return inRange(h.timestamp);
    });

    let rows: Record<string, unknown>[] = [];

    switch (view) {
      case '01_log_history':
        rows = scopedHistory.map((h) => ({
          Timestamp: h.timestamp,
          Employee: h.actor,
          'Account Ref': h.accountNumber,
          Portfolio: h.customerName || '—',
          Event: h.type,
          Status: 'Recorded',
          Details: h.summary,
        }));
        break;
      case '02_call_history':
      case '05_all_calls_history':
        rows = scopedCalls.map((c) => ({
          Timestamp: c.startedAt,
          Employee: c.agentName || 'Unknown',
          'Account Ref': c.accountNumber || '—',
          Portfolio: c.campaign || '—',
          Event: c.direction === 'inbound' ? 'Inbound Call' : 'Outbound Call',
          Status: c.status,
          Details: `${c.maskedTo} • ${c.talkSeconds ?? c.durationSec ?? 0}s • ${c.disposition || 'Pending'}`,
        }));
        break;
      case '03_call_history_details':
        rows = scopedCalls.map((c) => ({
          Timestamp: c.startedAt,
          Employee: c.agentName || 'Unknown',
          'Account Ref': c.accountNumber || '—',
          Portfolio: c.campaign || '—',
          Event: c.callUuid,
          Status: c.status,
          Details: `ProviderID: ${c.providerCallId || 'N/A'} | Answered: ${c.answeredAt || 'No'} | Ended: ${c.endedAt || 'Active'} | Cause: ${c.hangupCause || 'N/A'}`,
        }));
        break;
      case '04_dialed_responses':
        rows = scopedCalls.map((c) => ({
          Timestamp: c.startedAt,
          Employee: c.agentName || 'Unknown',
          'Account Ref': c.accountNumber || '—',
          Portfolio: c.campaign || '—',
          Event: c.disposition || c.status,
          Status: c.status,
          Details: c.wrapUpNotes || `Duration: ${c.talkSeconds ?? 0}s`,
        }));
        break;
      case '06_incoming_sip_call':
        rows = scopedCalls
          .filter((c) => c.direction === 'inbound' && (c.sipCallId || c.source === 'webrtc'))
          .map((c) => ({
            Timestamp: c.startedAt,
            Employee: c.agentName || 'Unassigned',
            'Account Ref': c.accountNumber || '—',
            Portfolio: c.campaign || '—',
            Event: 'Incoming SIP',
            Status: c.status,
            Details: `SIP Call ID: ${c.sipCallId || c.callUuid} from ${c.maskedFrom}`,
          }));
        break;
      case '07_inbound_calls':
        rows = scopedCalls
          .filter((c) => c.direction === 'inbound')
          .map((c) => ({
            Timestamp: c.startedAt,
            Employee: c.agentName || 'Unassigned',
            'Account Ref': c.accountNumber || '—',
            Portfolio: c.campaign || '—',
            Event: 'Inbound Call',
            Status: c.status,
            Details: `From ${c.maskedFrom} • ${c.talkSeconds ?? c.durationSec ?? 0}s`,
          }));
        break;
      case '08_paid_history':
        rows = mockDb.payments
          .filter((p) => {
            if (actor.agencyId && (p.agencyId || 'ag-1') !== actor.agencyId) return false;
            if (actor.canonicalRole === 'EMPLOYEE' && p.collectedById !== actor.userId && p.collectedBy !== actor.userName) {
              return false;
            }
            return inRange(p.paidAt);
          })
          .map((p) => ({
            Timestamp: p.paidAt,
            Employee: p.collectedBy,
            'Account Ref': p.accountNumber,
            Portfolio: p.portfolioName || p.campaign || '—',
            Event: `${p.mode} Payment`,
            Status: p.status,
            Details: `₹${p.amount.toLocaleString('en-IN')} (${p.receiptNo})`,
          }));
        break;
      case '09_settlement_history':
        rows = mockDb.payments
          .filter((p) => {
            if (p.paymentType !== 'Full' && p.status !== 'Cleared') return false;
            if (actor.agencyId && (p.agencyId || 'ag-1') !== actor.agencyId) return false;
            if (actor.canonicalRole === 'EMPLOYEE' && p.collectedById !== actor.userId && p.collectedBy !== actor.userName) {
              return false;
            }
            return inRange(p.paidAt);
          })
          .map((p) => ({
            Timestamp: p.paidAt,
            Employee: p.collectedBy,
            'Account Ref': p.accountNumber,
            Portfolio: p.portfolioName || p.campaign || '—',
            Event: 'Settlement',
            Status: p.status,
            Details: `Settled ₹${p.amount.toLocaleString('en-IN')} (${p.receiptNo})`,
          }));
        break;
      case '10_ptp_history':
        rows = mockDb.followUpTasks
          .filter((t) => (t.taskType === 'PTP' || t.taskType === 'BPTP') && (!actor.agencyId || t.agencyId === actor.agencyId) && (actor.canonicalRole !== 'EMPLOYEE' || t.assignedToId === actor.userId) && inRange(t.createdAt))
          .map((t) => ({
            Timestamp: t.createdAt,
            Employee: t.createdByName,
            'Account Ref': t.accountNumber,
            Portfolio: t.portfolioName,
            Event: t.taskType,
            Status: t.status,
            Details: `Promised ₹${t.promisedAmount ?? 0} due ${t.dueDate} • ${t.remarks}`,
          }));
        break;
      case '11_cbk_history':
        rows = mockDb.followUpTasks
          .filter((t) => t.taskType === 'CBK' && (!actor.agencyId || t.agencyId === actor.agencyId) && (actor.canonicalRole !== 'EMPLOYEE' || t.assignedToId === actor.userId) && inRange(t.createdAt))
          .map((t) => ({
            Timestamp: t.createdAt,
            Employee: t.createdByName,
            'Account Ref': t.accountNumber,
            Portfolio: t.portfolioName,
            Event: 'CBK',
            Status: t.status,
            Details: `Due ${t.dueDate} ${t.dueTime} • ${t.remarks}`,
          }));
        break;
      case '12_trace_history':
        rows = mockDb.followUpTasks
          .filter((t) => (t.taskType === 'TRACE' || t.taskType === 'REFUSAL') && (!actor.agencyId || t.agencyId === actor.agencyId) && (actor.canonicalRole !== 'EMPLOYEE' || t.assignedToId === actor.userId) && inRange(t.createdAt))
          .map((t) => ({
            Timestamp: t.createdAt,
            Employee: t.createdByName,
            'Account Ref': t.accountNumber,
            Portfolio: t.portfolioName,
            Event: t.taskType,
            Status: t.status,
            Details: `${t.traceReason || t.refusalReason || ''} • ${t.remarks}`,
          }));
        break;
      case '13_allocation_history':
        rows = mockDb.batchAllocationHistory
          .filter((b) => {
            if (actor.canonicalRole === 'EMPLOYEE' && b.toAgentId !== actor.userId && b.fromAgentId !== actor.userId) {
              return false;
            }
            return true;
          })
          .map((b) => ({
            Timestamp: new Date().toISOString(),
            Employee: b.toAgentName,
            'Account Ref': b.accountId,
            Portfolio: b.toPortfolioId || '—',
            Event: 'Allocation',
            Status: 'Assigned',
            Details: `${b.fromAgentName || 'Pool'} → ${b.toAgentName} (Batch ${b.batchId})`,
          }));
        break;
      case '14_user_activities':
        rows = mockDb.auditLogs
          .filter((a) => (actor.canonicalRole !== 'EMPLOYEE' || a.userId === actor.userId) && inRange(a.createdAt))
          .map((a) => ({
            Timestamp: a.createdAt,
            Employee: a.userName || a.userId,
            'Account Ref': a.entityId,
            Portfolio: a.entity,
            Event: a.action,
            Status: 'Audited',
            Details: JSON.stringify(a.detailsJson || {}),
          }));
        break;
      case '15_dialer_history':
        rows = mockDb.autoDialQueues
          .filter((q) => (!actor.agencyId || q.agencyId === actor.agencyId) && (actor.canonicalRole !== 'EMPLOYEE' || q.employeeId === actor.userId) && inRange(q.createdAt))
          .map((q) => ({
            Timestamp: q.createdAt,
            Employee: q.employeeName,
            'Account Ref': `${q.items.length} accounts`,
            Portfolio: q.campaign || 'All',
            Event: 'Auto Dial Session',
            Status: q.status,
            Details: `Completed ${q.items.filter((i) => i.status !== 'pending').length}/${q.items.length}`,
          }));
        break;
      case '16_dialer_logs':
        rows = telephonyStore.rawWebhookEvents
          .filter((ev) => inRange(ev.receivedAt))
          .slice(0, 200)
          .map((ev) => ({
            Timestamp: ev.receivedAt,
            Employee: 'Telephony Engine',
            'Account Ref': String(ev.payload?.CallUUID || ev.id),
            Portfolio: 'VoBiz/SIP',
            Event: ev.eventType,
            Status: ev.processed ? 'Processed' : 'Pending',
            Details: ev.error || `Event ${ev.eventType}`,
          }));
        break;
      case '17_dialer_responses':
        rows = mockDb.autoDialQueues
          .filter((q) => (!actor.agencyId || q.agencyId === actor.agencyId) && (actor.canonicalRole !== 'EMPLOYEE' || q.employeeId === actor.userId))
          .flatMap((q) =>
            q.items.map((item) => ({
              Timestamp: item.startedAt || q.createdAt,
              Employee: q.employeeName,
              'Account Ref': item.accountNumber,
              Portfolio: q.campaign || 'All',
              Event: item.disposition || item.status,
              Status: item.status,
              Details: item.skipReason || (item.callUuid ? `Call ${item.callUuid}` : 'Queued'),
            })),
          );
        break;
      default:
        rows = [];
    }

    if (search) {
      rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(search)));
    }
    return { view, rows };
  }

  router.get('/history/v2', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const pageSizeRaw = Number(req.query.pageSize || 10);
    const pageSize = [10, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 10;
    const page = Math.max(1, Number(req.query.page || 1));
    const sortDir = sanitizeString(req.query.sortDir) === 'asc' ? 'asc' : 'desc';

    const { view, rows } = computeHistoryRows(req);
    const sorted = [...rows].sort((a, b) => {
      const ta = String(a.Timestamp || '');
      const tb = String(b.Timestamp || '');
      return sortDir === 'asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });

    const total = sorted.length;
    const start = (page - 1) * pageSize;
    const paged = sorted.slice(start, start + pageSize);

    res.json({
      view,
      views: HISTORY_VIEWS,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      rows: paged,
    });
  });

  router.get('/history/v2/export', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const format = sanitizeString(req.query.format).toLowerCase() === 'xlsx' ? 'xlsx' : 'csv';
    const scope = sanitizeString(req.query.scope).toLowerCase() === 'page' ? 'page' : 'all';
    const pageSizeRaw = Number(req.query.pageSize || 10);
    const pageSize = [10, 25, 50, 100].includes(pageSizeRaw) ? pageSizeRaw : 10;
    const page = Math.max(1, Number(req.query.page || 1));
    const sortDir = sanitizeString(req.query.sortDir) === 'asc' ? 'asc' : 'desc';

    const { view, rows } = computeHistoryRows(req);
    const sorted = [...rows].sort((a, b) => {
      const ta = String(a.Timestamp || '');
      const tb = String(b.Timestamp || '');
      return sortDir === 'asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });

    const selected = scope === 'page' ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted;
    const headers = selected.length > 0 ? Object.keys(selected[0]) : ['Timestamp', 'Employee', 'Account Ref', 'Portfolio', 'Event', 'Status', 'Details'];
    const rowsToWrite = selected.length > 0 ? selected : [];
    const fileName = `solvance-history-${view}-${scope}.${format}`;

    if (format === 'xlsx') {
      const buf = await buildXlsxBuffer(view, headers, rowsToWrite);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(buf);
      return;
    }
    const csv = buildCsvBuffer(headers, rowsToWrite);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(csv);
  });

  return router;
}
