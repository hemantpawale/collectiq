import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import {
  authenticate,
  AuthedRequest,
  canUserUploadOrDelete,
  requireRole,
  sanitizeString,
} from '../middleware/auth.ts';
import {
  Account,
  AllocationBatch,
  BatchAllocationHistoryEntry,
  CampaignFormat,
  DpCodeConfig,
  ManualFormat,
  PortfolioConfig,
  PortfolioValuesConfig,
  RevertPolicy,
  UploadJob,
} from '../types.ts';
import { applyDataVisibilityToAccount, recordAuditLog } from '../utils/dataVisibility.ts';
import { getPortfolioAllocationStats } from '../services/allocationPolicy.ts';

function getAgencyScope(req: AuthedRequest): string | null {
  return req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
}

function requireAgencyAdminOnly(req: AuthedRequest, res: import('express').Response, next: import('express').NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'Agency Admin' && req.user.role !== 'Admin') {
    res.status(403).json({
      error: 'Only Agency Admin / Admin can perform Shuffle or Transfer Account operations.',
      code: 'AGENCY_ADMIN_ONLY',
    });
    return;
  }
  next();
}

function reassignAccountOpenWork(params: {
  account: Account;
  fromAgentId: string;
  toAgentId: string;
  toAgentName: string;
}) {
  const { account, fromAgentId, toAgentId, toAgentName } = params;
  const nowIso = new Date().toISOString();
  for (const t of mockDb.followUpTasks) {
    if (
      t.accountId === account.id &&
      (t.status === 'Open' || t.status === 'Rescheduled') &&
      (!fromAgentId || t.assignedToId === fromAgentId)
    ) {
      t.assignedToId = toAgentId;
      t.assignedToName = toAgentName;
      t.updatedAt = nowIso;
    }
  }
  for (const r of mockDb.callbackReminders) {
    if (
      r.accountId === account.id &&
      r.status !== 'completed' &&
      r.status !== 'cancelled' &&
      (!fromAgentId || r.employeeId === fromAgentId)
    ) {
      r.employeeId = toAgentId;
    }
  }
  for (const q of mockDb.autoDialQueues) {
    if (q.employeeId === fromAgentId && (q.status === 'running' || q.status === 'paused')) {
      for (const item of q.items) {
        if (item.accountId === account.id && item.status === 'pending') {
          item.status = 'skipped';
          item.skipReason = 'Account reassigned';
        }
      }
    }
  }
}

function normalizePhone10(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function parseNumericAmount(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw ?? '').replace(/[₹$,\s]/g, '').trim();
  if (!cleaned) return 0;
  return Number(cleaned);
}

function parseFlexibleDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return '';
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
  if (typeof raw === 'number') {
    if (raw >= 30000 && raw <= 60000) {
      const utc = new Date(Date.UTC(1899, 11, 30 + Math.floor(raw)));
      return Number.isNaN(utc.getTime()) ? null : utc.toISOString().slice(0, 10);
    }
    return null;
  }
  const str = String(raw).trim();
  if (/^\d{7,}$/.test(str)) return null;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const dt = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(dt.getTime()) ? null : iso;
  }
  const ts = Date.parse(str);
  if (Number.isNaN(ts)) return null;
  const yr = new Date(ts).getUTCFullYear();
  if (yr < 1990 || yr > 2100) return null;
  return new Date(ts).toISOString().slice(0, 10);
}

function normalizeAccountNo(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return Number.isInteger(raw)
      ? raw.toFixed(0)
      : raw.toLocaleString('fullwide', { useGrouping: false });
  }
  const cleaned = String(raw)
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      return num.toLocaleString('fullwide', { useGrouping: false });
    }
  }
  return cleaned;
}

function isValidPhone10(raw: unknown): boolean {
  const n = normalizePhone10(raw);
  return /^[6-9]\d{9}$/.test(n) || /^\d{10}$/.test(n);
}

function bucketFromDpd(dpd: number): string {
  if (dpd <= 30) return 'B0 (0-30)';
  if (dpd <= 60) return 'B1 (31-60)';
  if (dpd <= 90) return 'B2 (61-90)';
  if (dpd <= 180) return 'B3 (91-180)';
  return 'B4 (180+)';
}

function getAssignableAgents(agencyId: string | null) {
  const userAgents = mockDb.users
    .filter(
      (u) =>
        u.active &&
        (u.role === 'Employee' || u.role === 'Agent' || u.role === 'FOS' || u.role === 'Manager') &&
        (!agencyId || u.agencyId === agencyId),
    )
    .map((u) => ({ id: u.id, name: u.name, team: u.team || 'Operations', role: u.role, capacity: 100 }));
  if (userAgents.length > 0) return userAgents;
  return mockDb.agents
    .filter((a) => !agencyId || (a.agencyId || 'ag-1') === agencyId)
    .map((a) => ({ id: a.id, name: a.name, team: a.team, role: 'Agent', capacity: 100 }));
}

function withTransaction<T>(fn: () => T): T {
  const accountsBackup = mockDb.accounts.map((a) => ({ ...a }));
  const batchesBackup = mockDb.allocationBatches.map((b) => ({ ...b }));
  const historyBackup = mockDb.batchAllocationHistory.map((h) => ({ ...h }));
  try {
    const result = fn();
    saveDatabase();
    return result;
  } catch (err) {
    mockDb.accounts = accountsBackup;
    mockDb.allocationBatches = batchesBackup;
    mockDb.batchAllocationHistory = historyBackup;
    throw err;
  }
}

function evaluateRevertPolicyAccounts(policy: RevertPolicy, agencyId: string | null): Account[] {
  const nowMs = Date.now();
  const thresholdMs = policy.threshold * 86400000;
  return mockDb.accounts.filter((acc) => {
    if (agencyId && (acc.agencyId || 'ag-1') !== agencyId) return false;
    if (policy.portfolioId && acc.portfolioId !== policy.portfolioId) return false;
    if (!acc.agentId) return false;
    const pf = mockDb.portfolios.find((p) => p.id === acc.portfolioId);
    if (pf?.status === 'Archived') return false;

    if (policy.conditionType === 'no_contact_days') {
      const lastMs = Date.parse(acc.lastContactedAt || acc.createdAt || '');
      return !Number.isNaN(lastMs) && nowMs - lastMs >= thresholdMs;
    }
    if (policy.conditionType === 'no_ptp_days') {
      const hasRecentPtp = mockDb.ptpHistory.some(
        (p) => p.accountId === acc.id && nowMs - Date.parse(p.createdAt) < thresholdMs,
      );
      return !hasRecentPtp && acc.disposition !== 'PTP';
    }
    if (policy.conditionType === 'no_call_attempts') {
      const attempts = mockDb.callLogs.filter((c) => c.accountId === acc.id).length;
      return attempts <= policy.threshold;
    }
    return false;
  });
}

function executeRevertPolicy(
  policy: RevertPolicy,
  triggeredBy: string,
  agencyId: string | null,
  io?: SocketIOServer,
) {
  const targets = evaluateRevertPolicyAccounts(policy, agencyId);
  const now = new Date().toISOString();
  const affectedIds: string[] = [];

  withTransaction(() => {
    const batchId = `batch-${Date.now()}`;
    for (const acc of targets) {
      mockDb.batchAllocationHistory.unshift({
        id: `bah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        batchId,
        accountId: acc.id,
        fromAgentId: acc.agentId,
        fromAgentName: acc.agentName,
        toAgentId: '',
        toAgentName: 'Unassigned',
        fromPortfolioId: acc.portfolioId || '',
        toPortfolioId:
          policy.action === 'move_to_portfolio' && policy.targetPortfolioId
            ? policy.targetPortfolioId
            : acc.portfolioId || '',
      });
      acc.agentId = '';
      acc.agentName = 'Unassigned';
      acc.allocationBatchId = null;
      if (policy.action === 'move_to_portfolio' && policy.targetPortfolioId) {
        const dest = mockDb.portfolios.find((p) => p.id === policy.targetPortfolioId);
        if (dest) {
          acc.portfolioId = dest.id;
          acc.campaign = dest.name;
        }
      }
      affectedIds.push(acc.id);
    }

    if (affectedIds.length > 0) {
      mockDb.allocationBatches.unshift({
        id: batchId,
        portfolioId: policy.portfolioId || 'global',
        agencyId,
        type: 'revert',
        paramsJson: { policyId: policy.id, policyName: policy.name },
        accountsCount: affectedIds.length,
        status: 'completed',
        createdBy: triggeredBy,
        createdAt: now,
      });
    }

    policy.lastRunAt = now;
    mockDb.revertPolicyRuns.unshift({
      id: `rpr-${Date.now()}`,
      policyId: policy.id,
      policyName: policy.name,
      runAt: now,
      affectedCount: affectedIds.length,
      affectedAccountIds: affectedIds,
      triggeredBy,
    });
    recordAuditLog({
      userId: triggeredBy,
      action: 'revert_policy_run',
      entity: 'revert_policy',
      entityId: policy.id,
      detailsJson: { affectedCount: affectedIds.length },
    });
  });

  if (affectedIds.length > 0 && io) {
    io.emit('accounts:allocated', { type: 'revert_policy', count: affectedIds.length });
  }
  return { affectedCount: affectedIds.length, affectedAccountIds: affectedIds };
}

export function startRevertPolicyScheduler(io: SocketIOServer): NodeJS.Timeout {
  let lastMinuteChecked = '';
  return setInterval(() => {
    const now = new Date();
    const hhmm = now.toISOString().slice(11, 16);
    const today = now.toISOString().slice(0, 10);
    if (hhmm === lastMinuteChecked) return;
    lastMinuteChecked = hhmm;

    for (const policy of mockDb.revertPolicies) {
      if (!policy.isActive) continue;
      if (policy.runTime === hhmm && (!policy.lastRunAt || policy.lastRunAt.slice(0, 10) !== today)) {
        try {
          executeRevertPolicy(policy, 'scheduler', policy.agencyId ?? null, io);
        } catch (err) {
          console.error('[RevertScheduler] Policy run failed:', err);
        }
      }
    }

    // Auto-revert accounts whose allocationTo date has expired
    let expiredCount = 0;
    for (const acc of mockDb.accounts) {
      if (acc.agentId && acc.allocationTo && acc.allocationTo < today) {
        acc.agentId = '';
        acc.agentName = 'Unassigned';
        acc.allocationBatchId = null;
        expiredCount += 1;
      }
    }
    if (expiredCount > 0) {
      saveDatabase();
      io.emit('accounts:allocated', { type: 'auto_expiry_revert', count: expiredCount });
    }
  }, 60 * 1000);
}

export function createPortfolioSettingsRouter(io: SocketIOServer): Router {
  const router = Router();

  // ── 3.1 SET DP CODES ──────────────────────────────────────────────────────
  router.get('/dp-codes', authenticate, (_req, res) => {
    const codes = [...mockDb.dpCodes].sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ dpCodes: codes });
  });

  const dpCodeSchema = z.object({
    code: z.string().min(1).max(20),
    label: z.string().min(1).max(60),
    category: z.enum(['PTP', 'CBK', 'BPTP', 'LPTP', 'RNR', 'Wrong Number', 'Dispute', 'Paid', 'Other']),
    color: z.string().min(3).max(20).default('#F97316'),
    requiresDate: z.boolean().default(false),
    requiresAmount: z.boolean().default(false),
    requiresRemark: z.boolean().default(false),
    isActive: z.boolean().default(true),
  });

  router.post('/dp-codes', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
    const parsed = dpCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid DP code payload', details: parsed.error.flatten() });
      return;
    }
    const cleanCode = sanitizeString(parsed.data.code).toUpperCase();
    if (mockDb.dpCodes.some((d) => d.code.toUpperCase() === cleanCode)) {
      res.status(409).json({ error: `DP code ${cleanCode} already exists` });
      return;
    }
    const maxSort = mockDb.dpCodes.reduce((m, d) => Math.max(m, d.sortOrder), 0);
    const item: DpCodeConfig = {
      id: `dp-${Date.now()}`,
      code: cleanCode,
      label: sanitizeString(parsed.data.label),
      category: parsed.data.category,
      color: parsed.data.color,
      requiresDate: parsed.data.requiresDate,
      requiresAmount: parsed.data.requiresAmount,
      requiresRemark: parsed.data.requiresRemark,
      isActive: parsed.data.isActive,
      sortOrder: maxSort + 1,
    };
    mockDb.dpCodes.push(item);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'create',
      entity: 'dp_code',
      entityId: item.id,
      detailsJson: { code: item.code },
    });
    saveDatabase();
    res.status(201).json({ dpCode: item });
  });

  router.patch('/dp-codes/:id', authenticate, requireRole('Super Admin', 'Agency Admin', 'Admin'), (req: AuthedRequest, res) => {
    const item = mockDb.dpCodes.find((d) => d.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'DP code not found' });
      return;
    }
    const actorAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
    if (actorAgencyId && item.agencyId && item.agencyId !== actorAgencyId) {
      res.status(403).json({ error: 'Cross-agency DP code edit denied' });
      return;
    }
    if (actorAgencyId && (typeof req.body.isActive === 'boolean' || typeof req.body.code === 'string')) {
      res.status(403).json({ error: 'Agency Admins can edit/rename labels only, not disable or change DP codes.' });
      return;
    }
    if (typeof req.body.label === 'string') item.label = sanitizeString(req.body.label);
    if (typeof req.body.category === 'string' && !actorAgencyId) item.category = req.body.category;
    if (typeof req.body.color === 'string') item.color = req.body.color;
    if (typeof req.body.requiresDate === 'boolean' && !actorAgencyId) item.requiresDate = req.body.requiresDate;
    if (typeof req.body.requiresAmount === 'boolean' && !actorAgencyId) item.requiresAmount = req.body.requiresAmount;
    if (typeof req.body.requiresRemark === 'boolean' && !actorAgencyId) item.requiresRemark = req.body.requiresRemark;
    if (typeof req.body.isActive === 'boolean' && !actorAgencyId) item.isActive = req.body.isActive;
    if (typeof req.body.sortOrder === 'number' && !actorAgencyId) item.sortOrder = req.body.sortOrder;

    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'update',
      entity: 'dp_code',
      entityId: item.id,
      detailsJson: { code: item.code, label: item.label },
    });
    saveDatabase();
    res.json({ dpCode: item });
  });

  router.delete('/dp-codes/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
    const idx = mockDb.dpCodes.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'DP code not found' });
      return;
    }
    const item = mockDb.dpCodes[idx];
    const usedInLogs =
      mockDb.callLogs.some((c) => c.disposition === item.code) ||
      mockDb.followUpTasks.some((t) => t.dpCode === item.code || t.dpCodeId === item.id) ||
      mockDb.accounts.some((a) => a.disposition === item.code || a.dpCode === item.code);
    if (usedInLogs) {
      item.isActive = false;
      item.retiredAt = new Date().toISOString();
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'retire',
        entity: 'dp_code',
        entityId: item.id,
        detailsJson: { code: item.code },
      });
      saveDatabase();
      res.json({ retired: true, softDeleted: true, dpCode: item });
      return;
    }
    mockDb.dpCodes.splice(idx, 1);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'delete',
      entity: 'dp_code',
      entityId: item.id,
      detailsJson: { code: item.code },
    });
    saveDatabase();
    res.json({ deleted: true });
  });

  router.post('/dp-codes/reorder', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const ids = Array.isArray(req.body.orderedIds) ? (req.body.orderedIds as string[]) : [];
    ids.forEach((id, i) => {
      const found = mockDb.dpCodes.find((d) => d.id === id);
      if (found) found.sortOrder = i + 1;
    });
    saveDatabase();
    res.json({ dpCodes: [...mockDb.dpCodes].sort((a, b) => a.sortOrder - b.sortOrder) });
  });

  router.post('/dp-codes/import', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    let imported = 0;
    let maxSort = mockDb.dpCodes.reduce((m, d) => Math.max(m, d.sortOrder), 0);
    for (const r of rows) {
      const parsed = dpCodeSchema.safeParse(r);
      if (!parsed.success) continue;
      const code = sanitizeString(parsed.data.code).toUpperCase();
      if (mockDb.dpCodes.some((d) => d.code.toUpperCase() === code)) continue;
      maxSort += 1;
      mockDb.dpCodes.push({
        id: `dp-${Date.now()}-${imported}`,
        code,
        label: sanitizeString(parsed.data.label),
        category: parsed.data.category,
        color: parsed.data.color,
        requiresDate: parsed.data.requiresDate,
        requiresAmount: parsed.data.requiresAmount,
        requiresRemark: parsed.data.requiresRemark,
        isActive: parsed.data.isActive,
        sortOrder: maxSort,
      });
      imported += 1;
    }
    saveDatabase();
    res.json({ imported });
  });

  // ── 3.3 CREATE PORTFOLIO + BACKGROUND UPLOAD JOB ──────────────────────────
  router.post('/upload-jobs', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to upload portfolio files.' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const mode = (req.body.mode || 'create_portfolio') as UploadJob['type'];
    const portfolioInput = req.body.portfolio || {};
    const existingPortfolioId = typeof req.body.portfolioId === 'string' ? req.body.portfolioId : '';
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    const importOnlyValid = Boolean(req.body.importOnlyValid);
    const duplicateStrategy = (
      ['reject', 'keep_first', 'keep_last', 'merge_sum', 'keep_all_suffixed'].includes(String(req.body.duplicateStrategy))
        ? String(req.body.duplicateStrategy)
        : 'keep_first'
    ) as 'reject' | 'keep_first' | 'keep_last' | 'merge_sum' | 'keep_all_suffixed';
    const fileName = sanitizeString(req.body.fileName || 'upload.xlsx');

    if (rows.length > 100000) {
      res.status(400).json({ error: 'Maximum 100,000 rows per upload job.' });
      return;
    }

    let targetPortfolio: PortfolioConfig | undefined;
    const now = new Date().toISOString();
    if (mode === 'create_portfolio') {
      const pfName = sanitizeString(portfolioInput.name);
      if (!pfName || pfName.length < 2) {
        res.status(400).json({ error: 'Portfolio name is required' });
        return;
      }
      if (
        mockDb.portfolios.some(
          (p) =>
            p.name.toLowerCase() === pfName.toLowerCase() &&
            (!agencyId || (p.agencyId || 'ag-1') === agencyId),
        )
      ) {
        res.status(409).json({ error: `Portfolio "${pfName}" already exists` });
        return;
      }
      targetPortfolio = {
        id: `pf-${Date.now()}`,
        agencyId,
        name: pfName,
        code: sanitizeString(portfolioInput.code || pfName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || `PF${Date.now()}`),
        clientName: sanitizeString(portfolioInput.clientName || ''),
        productType: sanitizeString(portfolioInput.productType || 'Personal Loan'),
        description: sanitizeString(portfolioInput.description || ''),
        bucket: sanitizeString(portfolioInput.bucket || 'All Buckets'),
        minOverdueAmount: Number(portfolioInput.minOverdueAmount) || 0,
        maxOverdueAmount: Number(portfolioInput.maxOverdueAmount) || 10000000,
        minLoanAmount: Number(portfolioInput.minLoanAmount) || 0,
        maxLoanAmount: Number(portfolioInput.maxLoanAmount) || 50000000,
        allocationFrom: portfolioInput.startDate || now.slice(0, 10),
        allocationTo: portfolioInput.endDate || new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
        startDate: portfolioInput.startDate || now.slice(0, 10),
        endDate: portfolioInput.endDate || '',
        manualFormatId: portfolioInput.manualFormatId || null,
        status: 'Active',
        createdBy: req.user?.name || 'Admin',
        createdAt: now.slice(0, 10),
        updatedAt: now.slice(0, 10),
      };
      mockDb.portfolios.unshift(targetPortfolio);
    } else {
      targetPortfolio = mockDb.portfolios.find((p) => p.id === existingPortfolioId);
      if (!targetPortfolio) {
        res.status(404).json({ error: 'Target portfolio not found' });
        return;
      }
    }

    const errors: UploadJob['errors'] = [];
    const seenInFile = new Map<string, number>();
    const suffixCounts = new Map<string, number>();
    const existingAccountNos = new Map<string, Account>();
    for (const acc of mockDb.accounts) {
      if (acc.portfolioId === targetPortfolio.id) {
        const normExisting = normalizeAccountNo(acc.accountNumber).toLowerCase();
        if (normExisting) existingAccountNos.set(normExisting, acc);
      }
    }

    const validRows: { rowIdx: number; data: Record<string, unknown> }[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = { ...(rows[i] as Record<string, unknown>) };
      const rowNum = i + 2;
      let acNo = normalizeAccountNo(r.account_no ?? r.accountNumber ?? '');
      const custName = sanitizeString(r.customer_name || r.customerName || '');
      let mobileRaw = String(r.mobile || r.phone || '').trim();
      const altMobileRaw = String(r.alt_mobile || r.altPhone || '').trim();
      if (!isValidPhone10(mobileRaw) && isValidPhone10(altMobileRaw)) {
        mobileRaw = altMobileRaw;
        r.mobile = altMobileRaw;
      }
      const outAmt = parseNumericAmount(r.outstanding_amount ?? r.principalAmount ?? 0);
      const dueAmt = parseNumericAmount(r.due_amount ?? r.overdueAmount ?? 0);
      const parsedDueDate = parseFlexibleDate(r.due_date ?? r.dueDate);

      if (!acNo) {
        errors.push({ row: rowNum, field: 'account_no', message: 'Missing account_no' });
        continue;
      }
      if (!custName) {
        errors.push({ row: rowNum, accountNo: acNo, field: 'customer_name', message: 'Missing customer_name' });
        continue;
      }
      if (mobileRaw !== '' && !isValidPhone10(mobileRaw)) {
        errors.push({ row: rowNum, accountNo: acNo, field: 'mobile', message: `Invalid mobile: ${mobileRaw}` });
        continue;
      }
      if (!Number.isFinite(outAmt) || outAmt < 0 || !Number.isFinite(dueAmt) || dueAmt < 0) {
        errors.push({ row: rowNum, accountNo: acNo, field: 'amount', message: 'Negative or invalid amount' });
        continue;
      }
      if (parsedDueDate === null) {
        errors.push({ row: rowNum, accountNo: acNo, field: 'due_date', message: `Invalid date: ${String(r.due_date ?? r.dueDate ?? '')}` });
        continue;
      }

      const key = acNo.toLowerCase();
      if (mode !== 'update_accounts' && existingAccountNos.has(key) && duplicateStrategy !== 'keep_all_suffixed') {
        errors.push({ row: rowNum, accountNo: acNo, field: 'account_no', message: 'Duplicate account_no in portfolio' });
        continue;
      }

      if (seenInFile.has(key)) {
        if (duplicateStrategy === 'reject') {
          errors.push({ row: rowNum, accountNo: acNo, field: 'account_no', message: 'Duplicate account_no in file' });
          continue;
        }
        const existingIdx = seenInFile.get(key)!;
        if (duplicateStrategy === 'keep_first') {
          continue;
        }
        if (duplicateStrategy === 'keep_last') {
          r.account_no = acNo;
          validRows[existingIdx] = { rowIdx: rowNum, data: r };
          continue;
        }
        if (duplicateStrategy === 'merge_sum') {
          const prev = validRows[existingIdx].data;
          const prevOut = parseNumericAmount(prev.outstanding_amount ?? prev.principalAmount ?? 0) || 0;
          const prevDue = parseNumericAmount(prev.due_amount ?? prev.overdueAmount ?? 0) || 0;
          const prevDpd = Math.max(0, Math.round(Number(prev.dpd ?? 0) || 0));
          const curDpd = Math.max(0, Math.round(Number(r.dpd ?? 0) || 0));
          prev.outstanding_amount = prevOut + outAmt;
          prev.due_amount = prevDue + dueAmt;
          prev.dpd = Math.max(prevDpd, curDpd);
          if (parsedDueDate) prev.due_date = parsedDueDate;
          continue;
        }
        if (duplicateStrategy === 'keep_all_suffixed') {
          const nextNum = (suffixCounts.get(key) || 1) + 1;
          suffixCounts.set(key, nextNum);
          acNo = `${acNo}-${nextNum}`;
        }
      } else {
        suffixCounts.set(key, 1);
      }

      r.account_no = acNo;
      if (duplicateStrategy === 'keep_all_suffixed' && existingAccountNos.has(acNo.toLowerCase())) {
        let idxSuffix = suffixCounts.get(key) || 2;
        while (existingAccountNos.has(`${acNo}-${idxSuffix}`.toLowerCase())) {
          idxSuffix += 1;
        }
        acNo = `${acNo}-${idxSuffix}`;
        r.account_no = acNo;
      }

      seenInFile.set(acNo.toLowerCase(), validRows.length);
      validRows.push({ rowIdx: rowNum, data: r });
    }

    if (errors.length > 0 && !importOnlyValid) {
      if (mode === 'create_portfolio') {
        mockDb.portfolios = mockDb.portfolios.filter((p) => p.id !== targetPortfolio!.id);
      }
      res.status(400).json({
        error: `${errors.length} validation error(s) found. Enable "Import only valid rows" or fix the sheet.`,
        totalRows: rows.length,
        validCount: validRows.length,
        failedCount: errors.length,
        errors,
      });
      return;
    }

    const job: UploadJob = {
      id: `job-${Date.now()}`,
      type: mode,
      portfolioId: targetPortfolio.id,
      fileName,
      totalRows: rows.length,
      processedRows: 0,
      successRows: 0,
      failedRows: errors.length,
      errors,
      status: 'processing',
      createdBy: req.user?.sub || 'usr-0',
      createdAt: now,
    };
    mockDb.uploadJobs.unshift(job);

    const portfolioRef = targetPortfolio;
    const processChunk = (offset: number) => {
      const BATCH = 500;
      const slice = validRows.slice(offset, offset + BATCH);
      for (const { data: r } of slice) {
        const acNo = sanitizeString(r.account_no || r.accountNumber);
        const existing = existingAccountNos.get(acNo.toLowerCase());
        const dpdNum = Math.max(0, Math.round(Number(r.dpd ?? 0) || 0));
        const phone10 = normalizePhone10(r.mobile || r.phone);
        const outAmt = parseNumericAmount(r.outstanding_amount ?? r.principalAmount ?? 0) || 0;
        const dueAmt = parseNumericAmount(r.due_amount ?? r.overdueAmount ?? 0) || 0;
        const parsedDate = parseFlexibleDate(r.due_date ?? r.dueDate) || '';

        if (existing && mode === 'update_accounts') {
          existing.customerName = sanitizeString(r.customer_name || r.customerName) || existing.customerName;
          existing.phone = phone10 || existing.phone;
          existing.dpd = dpdNum;
          existing.bucket = sanitizeString(r.bucket) || bucketFromDpd(dpdNum);
          existing.principalAmount = outAmt;
          existing.overdueAmount = dueAmt;
          existing.city = sanitizeString(r.city) || existing.city;
          existing.state = sanitizeString(r.state) || existing.state;
          existing.pincode = sanitizeString(r.pincode) || existing.pincode;
          existing.dueDate = parsedDate || existing.dueDate || '';
        } else {
          const newAcc: Account = {
            id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            agencyId,
            accountNumber: acNo,
            customerName: sanitizeString(r.customer_name || r.customerName),
            crNumber: sanitizeString(r.cr_number || `CR-${acNo}`),
            phone: phone10,
            altPhone: normalizePhone10(r.alt_mobile || r.altPhone || ''),
            email: sanitizeString(r.email || ''),
            address: sanitizeString(r.address || ''),
            city: sanitizeString(r.city || 'Mumbai'),
            state: sanitizeString(r.state || ''),
            pincode: sanitizeString(r.pincode || ''),
            dueDate: parsedDate,
            source: 'Portfolio Upload',
            campaign: portfolioRef.name,
            group: portfolioRef.productType,
            bucket: sanitizeString(r.bucket) || bucketFromDpd(dpdNum),
            tcl: 'Standard',
            fosId: '',
            fosName: 'Unassigned',
            agentId: '',
            agentName: 'Unassigned',
            principalAmount: outAmt,
            overdueAmount: dueAmt,
            ptpAmount: 0,
            dpd: dpdNum,
            disposition: 'NC',
            dpCode: 'NC',
            vintage: dpdNum > 180 ? '12-24M' : dpdNum > 90 ? '6-12M' : '0-3M',
            lastContactedAt: now,
            nextFollowUpAt: now,
            portfolioId: portfolioRef.id,
            createdAt: now,
            status: 'Active',
          };
          mockDb.accounts.unshift(newAcc);
        }
        job.successRows += 1;
        job.processedRows += 1;
      }

      if (offset + BATCH < validRows.length) {
        setImmediate(() => processChunk(offset + BATCH));
      } else {
        job.status = 'completed';
        job.processedRows = rows.length;
        recordAuditLog({
          userId: req.user?.sub || 'usr-0',
          userName: req.user?.name,
          action: mode,
          entity: 'portfolio',
          entityId: portfolioRef.id,
          detailsJson: { totalRows: rows.length, successRows: job.successRows, failedRows: job.failedRows },
        });
        mockDb.history.unshift({
          id: `his-pf-${Date.now()}`,
          accountNumber: portfolioRef.code,
          customerName: portfolioRef.name,
          actor: req.user?.name || 'Admin',
          actorRole: req.user?.role || 'Admin',
          type: 'Allocation',
          summary: `Portfolio batch "${portfolioRef.name}" (${mode}): imported ${job.successRows} account(s) from ${fileName}`,
          timestamp: now,
        });
        saveDatabase();
      }
    };

    if (validRows.length === 0) {
      job.status = 'completed';
      saveDatabase();
    } else {
      processChunk(0);
    }

    res.status(201).json({ job, portfolio: targetPortfolio });
  });

  router.get('/upload-jobs/:id', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const job = mockDb.uploadJobs.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Upload job not found' });
      return;
    }
    res.json({ job });
  });

  // ── 3.4 SET VALUES ────────────────────────────────────────────────────────
  router.get('/values/:portfolioId', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const values = mockDb.portfolioValues.find((v) => v.portfolioId === req.params.portfolioId) || null;
    const history = mockDb.portfolioValueHistory.filter((h) => h.portfolioId === req.params.portfolioId);
    res.json({ values, history });
  });

  router.put('/values/:portfolioId', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const portfolio = mockDb.portfolios.find((p) => p.id === req.params.portfolioId);
    if (!portfolio) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const now = new Date().toISOString();
    const existing = mockDb.portfolioValues.find((v) => v.portfolioId === portfolio.id);
    const next: PortfolioValuesConfig = {
      id: existing?.id || `pv-${Date.now()}`,
      portfolioId: portfolio.id,
      targetCollectionAmount: Number(req.body.targetCollectionAmount) || 0,
      targetPercent: Number(req.body.targetPercent) || 0,
      dpdRangeMin: Number(req.body.dpdRangeMin) || 0,
      dpdRangeMax: Number(req.body.dpdRangeMax) || 365,
      bucketLabel: sanitizeString(req.body.bucketLabel || portfolio.bucket || 'All'),
      callAttemptsPerDay: Math.max(1, Number(req.body.callAttemptsPerDay) || 3),
      maxAttemptsPerAccount: Math.max(1, Number(req.body.maxAttemptsPerAccount) || 15),
      callingHoursStart: sanitizeString(req.body.callingHoursStart || '09:00'),
      callingHoursEnd: sanitizeString(req.body.callingHoursEnd || '19:00'),
      priorityWeight: Number(req.body.priorityWeight) || 1,
      ptpValidityDays: Math.max(1, Number(req.body.ptpValidityDays) || 3),
      updatedBy: req.user?.name || 'Admin',
      updatedAt: now,
    };

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (existing) {
      for (const k of Object.keys(next) as (keyof PortfolioValuesConfig)[]) {
        if (k === 'id' || k === 'portfolioId' || k === 'updatedAt' || k === 'updatedBy') continue;
        if (existing[k] !== next[k]) {
          changes[k] = { from: existing[k], to: next[k] };
        }
      }
      Object.assign(existing, next);
    } else {
      mockDb.portfolioValues.push(next);
      changes.initial = { from: null, to: 'Created' };
    }

    if (Object.keys(changes).length > 0) {
      mockDb.portfolioValueHistory.unshift({
        id: `pvh-${Date.now()}`,
        portfolioId: portfolio.id,
        changedBy: req.user?.name || 'Admin',
        changedAt: now,
        changes,
      });
    }
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'update_values',
      entity: 'portfolio_values',
      entityId: portfolio.id,
      detailsJson: changes,
    });
    saveDatabase();
    res.json({ values: next, history: mockDb.portfolioValueHistory.filter((h) => h.portfolioId === portfolio.id) });
  });

  router.post('/values/:portfolioId/copy', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const sourceId = String(req.body.sourcePortfolioId || '');
    const src = mockDb.portfolioValues.find((v) => v.portfolioId === sourceId);
    if (!src) {
      res.status(404).json({ error: 'Source portfolio has no saved values' });
      return;
    }
    const now = new Date().toISOString();
    const existing = mockDb.portfolioValues.find((v) => v.portfolioId === req.params.portfolioId);
    const copied: PortfolioValuesConfig = {
      ...src,
      id: existing?.id || `pv-${Date.now()}`,
      portfolioId: String(req.params.portfolioId),
      updatedBy: req.user?.name || 'Admin',
      updatedAt: now,
    };
    if (existing) Object.assign(existing, copied);
    else mockDb.portfolioValues.push(copied);
    saveDatabase();
    res.json({ values: copied });
  });

  // ── 3.6 & 3.10 PORTFOLIO LIST, ARCHIVE, RESTORE, EXPORT ──────────────────
  router.get('/portfolios', authenticate, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const search = sanitizeString(req.query.search).toLowerCase();
    const statusFilter = sanitizeString(req.query.status);
    const sortBy = sanitizeString(req.query.sortBy || 'createdAt');
    const sortDir = req.query.sortDir === 'asc' ? 1 : -1;
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(200, Math.max(5, Number(req.query.pageSize) || 25));

    const enriched = mockDb.portfolios
      .filter((p) => !p.deletedAt && (!agencyId || (p.agencyId || 'ag-1') === agencyId))
      .map((p) => {
        const stats = getPortfolioAllocationStats(p);
        return {
          ...p,
          accountCount: stats.accountCount,
          allocatedCount: stats.allocatedCount,
          unallocatedCount: stats.unallocatedCount,
          totalOverdue: stats.totalOverdue,
        };
      })
      .filter((p) => {
        if (statusFilter && p.status !== statusFilter) return false;
        if (search) {
          const hay = `${p.name} ${p.code} ${p.clientName || ''} ${p.productType}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const va = String((a as Record<string, unknown>)[sortBy] ?? '');
        const vb = String((b as Record<string, unknown>)[sortBy] ?? '');
        return va.localeCompare(vb) * sortDir;
      });

    const total = enriched.length;
    const start = (page - 1) * pageSize;
    res.json({
      portfolios: enriched.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      agents: getAssignableAgents(agencyId),
    });
  });

  router.patch('/portfolios/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    if (typeof req.body.name === 'string') p.name = sanitizeString(req.body.name);
    if (typeof req.body.clientName === 'string') p.clientName = sanitizeString(req.body.clientName);
    if (typeof req.body.productType === 'string') p.productType = sanitizeString(req.body.productType);
    if (typeof req.body.description === 'string') p.description = sanitizeString(req.body.description);
    if (typeof req.body.status === 'string') p.status = req.body.status;
    p.updatedAt = new Date().toISOString().slice(0, 10);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'update',
      entity: 'portfolio',
      entityId: p.id,
      detailsJson: { status: p.status },
    });
    saveDatabase();
    res.json({ portfolio: p });
  });

  router.delete('/portfolios/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to delete portfolios.' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const deleteAccounts = req.query.deleteAccounts === '1' || req.query.deleteAccounts === 'true';
    mockDb.portfolios = mockDb.portfolios.filter((pf) => pf.id !== p.id);
    let removedAccounts = 0;
    if (deleteAccounts) {
      const before = mockDb.accounts.length;
      mockDb.accounts = mockDb.accounts.filter(
        (a) =>
          !(
            (!agencyId || (a.agencyId || 'ag-1') === agencyId) &&
            (a.portfolioId === p.id || a.campaign === p.code)
          ),
      );
      removedAccounts = before - mockDb.accounts.length;
    }
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'delete',
      entity: 'portfolio',
      entityId: p.id,
      detailsJson: { name: p.name, removedAccounts },
    });
    saveDatabase();
    res.json({ deleted: true, portfolioId: p.id, removedAccounts });
  });

  router.post('/portfolios/:id/duplicate', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const src = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!src || (agencyId && (src.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const now = new Date().toISOString().slice(0, 10);
    const copy: PortfolioConfig = {
      ...src,
      id: `pf-${Date.now()}`,
      name: `${src.name} (Copy)`,
      code: `${src.code}-COPY`,
      status: 'Active',
      archivedAt: null,
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    mockDb.portfolios.unshift(copy);
    saveDatabase();
    res.status(201).json({ portfolio: copy });
  });

  router.post('/portfolios/:id/archive', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    p.status = 'Archived';
    p.archivedAt = new Date().toISOString();
    p.updatedAt = new Date().toISOString().slice(0, 10);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'archive',
      entity: 'portfolio',
      entityId: p.id,
    });
    saveDatabase();
    res.json({ portfolio: p });
  });

  router.delete('/portfolios/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to delete portfolios.' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const deleteAccounts = req.query.deleteAccounts === '1' || req.query.deleteAccounts === 'true';
    mockDb.portfolios = mockDb.portfolios.filter((pf) => pf.id !== p.id);
    let removedAccounts = 0;
    if (deleteAccounts) {
      const before = mockDb.accounts.length;
      mockDb.accounts = mockDb.accounts.filter(
        (a) =>
          !(
            (!agencyId || (a.agencyId || 'ag-1') === agencyId) &&
            (a.portfolioId === p.id || a.campaign === p.code)
          ),
      );
      removedAccounts = before - mockDb.accounts.length;
    }
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'delete',
      entity: 'portfolio',
      entityId: p.id,
      detailsJson: { name: p.name, removedAccounts },
    });
    saveDatabase();
    res.json({ deleted: true, portfolioId: p.id, removedAccounts });
  });

  router.post('/portfolios/:id/restore', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'Permission denied' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    p.status = 'Active';
    p.archivedAt = null;
    p.updatedAt = new Date().toISOString().slice(0, 10);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'restore',
      entity: 'portfolio',
      entityId: p.id,
    });
    saveDatabase();
    res.json({ portfolio: p });
  });

  router.delete('/portfolios/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to delete portfolios.' });
      return;
    }
    const agencyId = getAgencyScope(req);
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p || (agencyId && (p.agencyId || 'ag-1') !== agencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const deleteAccounts = req.query.deleteAccounts === '1' || req.query.deleteAccounts === 'true';
    mockDb.portfolios = mockDb.portfolios.filter((pf) => pf.id !== p.id);
    let removedAccounts = 0;
    if (deleteAccounts) {
      const before = mockDb.accounts.length;
      mockDb.accounts = mockDb.accounts.filter(
        (a) =>
          !(
            (!agencyId || (a.agencyId || 'ag-1') === agencyId) &&
            (a.portfolioId === p.id || a.campaign === p.code)
          ),
      );
      removedAccounts = before - mockDb.accounts.length;
    }
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'delete',
      entity: 'portfolio',
      entityId: p.id,
      detailsJson: { name: p.name, removedAccounts },
    });
    saveDatabase();
    res.json({ deleted: true, portfolioId: p.id, removedAccounts });
  });

  router.get('/portfolios/:id/export', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const p = mockDb.portfolios.find((pf) => pf.id === req.params.id);
    if (!p) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const accs = mockDb.accounts
      .filter((a) => a.portfolioId === p.id || a.campaign === p.name)
      .map((a) => applyDataVisibilityToAccount(a, req.user?.role));
    res.json({ portfolio: p, accounts: accs });
  });

  // ── 3.5 TRANSFER ACCOUNTS & 3.8/3.9 ALLOCATION / SHUFFLE / REVERT ─────────
  function filterTransferAccounts(body: Record<string, unknown>, agencyId: string | null): Account[] {
    const srcPortfolioId = String(body.sourcePortfolioId || '');
    const srcAgentId = String(body.sourceAgentId || '');
    const bucket = String(body.bucket || '');
    const state = String(body.state || '');
    const status = String(body.status || '');
    const dpdMin = body.dpdMin !== undefined && body.dpdMin !== '' ? Number(body.dpdMin) : null;
    const dpdMax = body.dpdMax !== undefined && body.dpdMax !== '' ? Number(body.dpdMax) : null;
    const amtMin = body.amountMin !== undefined && body.amountMin !== '' ? Number(body.amountMin) : null;
    const amtMax = body.amountMax !== undefined && body.amountMax !== '' ? Number(body.amountMax) : null;
    const acList = Array.isArray(body.accountNumbers)
      ? new Set((body.accountNumbers as string[]).map((s) => s.trim().toLowerCase()).filter(Boolean))
      : null;

    return mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (srcPortfolioId && a.portfolioId !== srcPortfolioId) return false;
      if (srcAgentId === 'UNASSIGNED' && a.agentId) return false;
      if (srcAgentId && srcAgentId !== 'UNASSIGNED' && a.agentId !== srcAgentId) return false;
      if (bucket && a.bucket !== bucket) return false;
      if (state && (a.state || '').toLowerCase() !== state.toLowerCase()) return false;
      if (status && a.status !== status) return false;
      if (dpdMin !== null && a.dpd < dpdMin) return false;
      if (dpdMax !== null && a.dpd > dpdMax) return false;
      if (amtMin !== null && a.overdueAmount < amtMin) return false;
      if (amtMax !== null && a.overdueAmount > amtMax) return false;
      if (acList && acList.size > 0 && !acList.has(a.accountNumber.toLowerCase())) return false;
      return true;
    });
  }

  router.post('/parse-workbook', authenticate, requireRole('Super Admin', 'Agency Admin', 'Admin', 'Manager'), (req: AuthedRequest, res) => {
    const fileBase64 = typeof req.body.fileBase64 === 'string' ? req.body.fileBase64 : '';
    const sheetNameReq = sanitizeString(req.body.sheetName);
    const headerRowIdx = Math.max(0, Number(req.body.headerRow || 1) - 1);
    if (!fileBase64) {
      res.status(400).json({ error: 'fileBase64 is required' });
      return;
    }
    try {
      const buf = Buffer.from(fileBase64, 'base64');
      const wb = XLSX.read(buf, { type: 'buffer', raw: false, cellText: true, cellDates: true });
      const sheetNames = wb.SheetNames || [];
      const activeSheet = sheetNameReq && sheetNames.includes(sheetNameReq) ? sheetNameReq : sheetNames[0];
      if (!activeSheet) {
        res.status(400).json({ error: 'Workbook contains no sheets' });
        return;
      }
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[activeSheet], {
        header: 1,
        raw: false,
        defval: '',
      });
      const headerRow = (rawMatrix[headerRowIdx] || []) as unknown[];
      const seenHeaders = new Map<string, number>();
      const headers = headerRow.map((h, i) => {
        const base = String(h ?? '').trim() || `Column_${i + 1}`;
        const count = (seenHeaders.get(base) || 0) + 1;
        seenHeaders.set(base, count);
        return count > 1 ? `${base}_${count}` : base;
      });
      const dataRows = rawMatrix.slice(headerRowIdx + 1).filter((r) => Array.isArray(r) && r.some((v) => String(v ?? '').trim() !== ''));
      const objects = dataRows.map((r) => {
        const obj: Record<string, string> = {};
        headers.forEach((h, i) => {
          obj[h] = String((r as unknown[])[i] ?? '');
        });
        return obj;
      });
      res.json({
        sheetNames,
        activeSheet,
        headers,
        totalRows: objects.length,
        sampleRows: objects.slice(0, 5),
        rows: objects,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to parse workbook' });
    }
  });

  router.post('/transfer/preview', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const matched = filterTransferAccounts(req.body || {}, getAgencyScope(req));
    res.json({
      count: matched.length,
      totalAmount: matched.reduce((s, a) => s + a.overdueAmount, 0),
    });
  });

  router.post('/transfer', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const matched = filterTransferAccounts(req.body || {}, agencyId);
    if (matched.length === 0) {
      res.status(400).json({ error: 'No matching accounts to transfer' });
      return;
    }
    const sourceAgentId = String(req.body.sourceAgentId || '');
    const targetPortfolioId = String(req.body.targetPortfolioId || '');
    const targetAgentId = String(req.body.targetAgentId || '');
    const reason = sanitizeString(req.body.reason || 'Agency transfer');
    const destPf = targetPortfolioId ? mockDb.portfolios.find((p) => p.id === targetPortfolioId) : undefined;
    const agents = getAssignableAgents(agencyId);
    const destAgent = targetAgentId ? agents.find((a) => a.id === targetAgentId) : undefined;
    if (!destPf && !destAgent && targetAgentId !== 'UNASSIGNED') {
      res.status(400).json({ error: 'Select a target portfolio and/or target agent' });
      return;
    }
    if (sourceAgentId && targetAgentId && sourceAgentId === targetAgentId) {
      res.status(400).json({ error: 'From Employee and To Employee must be distinct.' });
      return;
    }
    if (destAgent) {
      const destUser = mockDb.users.find((u) => u.id === destAgent.id);
      if (destUser && !destUser.active) {
        res.status(400).json({ error: 'Target employee is inactive.' });
        return;
      }
    }

    const now = new Date().toISOString();
    const batchId = `batch-${Date.now()}`;

    const batch = withTransaction(() => {
      for (const acc of matched) {
        const prevAgentId = acc.agentId;
        const entry: BatchAllocationHistoryEntry = {
          id: `bah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          batchId,
          accountId: acc.id,
          fromAgentId: acc.agentId,
          fromAgentName: acc.agentName,
          toAgentId: targetAgentId === 'UNASSIGNED' ? '' : destAgent?.id || acc.agentId,
          toAgentName: targetAgentId === 'UNASSIGNED' ? 'Unassigned' : destAgent?.name || acc.agentName,
          fromPortfolioId: acc.portfolioId || '',
          toPortfolioId: destPf?.id || acc.portfolioId || '',
        };
        mockDb.batchAllocationHistory.unshift(entry);
        if (destPf) {
          acc.portfolioId = destPf.id;
          acc.campaign = destPf.name;
        }
        if (targetAgentId === 'UNASSIGNED') {
          acc.agentId = '';
          acc.agentName = 'Unassigned';
        } else if (destAgent) {
          acc.agentId = destAgent.id;
          acc.agentName = destAgent.name;
          reassignAccountOpenWork({
            account: acc,
            fromAgentId: prevAgentId,
            toAgentId: destAgent.id,
            toAgentName: destAgent.name,
          });
        }
        acc.allocationBatchId = batchId;
      }
      const createdBatch: AllocationBatch = {
        id: batchId,
        portfolioId: destPf?.id || String(req.body.sourcePortfolioId || 'transfer'),
        agencyId,
        type: 'transfer',
        paramsJson: { ...(req.body || {}), reason },
        accountsCount: matched.length,
        status: 'completed',
        createdBy: req.user?.name || 'Admin',
        createdAt: now,
      };
      mockDb.allocationBatches.unshift(createdBatch);
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'transfer_accounts',
        entity: 'allocation_batch',
        entityId: batchId,
        detailsJson: { count: matched.length, reason, targetAgentId, sourceAgentId },
      });
      return createdBatch;
    });

    io.emit('accounts:allocated', { type: 'transfer', batchId, count: matched.length });
    res.status(201).json({ batch, transferredCount: matched.length });
  });

  // ── 3.8 RANDOM ALLOCATION ────────────────────────────────────────────────
  function computeRandomDistribution(req: AuthedRequest) {
    const agencyId = getAgencyScope(req);
    const portfolioId = String(req.body.portfolioId || '');
    const agentIds = Array.isArray(req.body.agentIds) ? (req.body.agentIds as string[]) : [];
    const mode = (req.body.mode || 'equal') as 'equal' | 'weighted' | 'fixed';
    const fixedCount = Math.max(1, Number(req.body.fixedCount) || 10);
    const weights = (req.body.weights || {}) as Record<string, number>;

    const accountIdsFilter = Array.isArray(req.body.accountIds) && req.body.accountIds.length > 0
      ? new Set(req.body.accountIds as string[])
      : null;

    const pool = mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (accountIdsFilter && !accountIdsFilter.has(a.id) && !accountIdsFilter.has(a.accountNumber)) return false;
      if (portfolioId && a.portfolioId !== portfolioId) return false;
      const pf = mockDb.portfolios.find((p) => p.id === a.portfolioId);
      if (pf?.status === 'Archived') return false;
      if (req.body.onlyUnallocated !== false && a.agentId) return false;
      if (req.body.bucket && a.bucket !== req.body.bucket) return false;
      if (req.body.state && (a.state || '').toLowerCase() !== String(req.body.state).toLowerCase()) return false;
      if (req.body.dpdMin !== undefined && req.body.dpdMin !== '' && a.dpd < Number(req.body.dpdMin)) return false;
      if (req.body.dpdMax !== undefined && req.body.dpdMax !== '' && a.dpd > Number(req.body.dpdMax)) return false;
      if (req.body.amountMin !== undefined && req.body.amountMin !== '' && a.overdueAmount < Number(req.body.amountMin)) return false;
      if (req.body.amountMax !== undefined && req.body.amountMax !== '' && a.overdueAmount > Number(req.body.amountMax)) return false;
      return true;
    });

    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const allAgents = getAssignableAgents(agencyId);
    const selected = allAgents.filter((a) => agentIds.includes(a.id));
    const assignments = new Map<string, Account[]>();
    selected.forEach((a) => assignments.set(a.id, []));

    if (selected.length > 0 && shuffled.length > 0) {
      if (mode === 'fixed') {
        let cursor = 0;
        for (const ag of selected) {
          const slice = shuffled.slice(cursor, cursor + fixedCount);
          assignments.set(ag.id, slice);
          cursor += fixedCount;
          if (cursor >= shuffled.length) break;
        }
      } else if (mode === 'weighted') {
        const totalWeight = selected.reduce((s, ag) => s + Math.max(1, Number(weights[ag.id]) || 1), 0);
        let cursor = 0;
        selected.forEach((ag, idx) => {
          const w = Math.max(1, Number(weights[ag.id]) || 1);
          const count =
            idx === selected.length - 1
              ? shuffled.length - cursor
              : Math.round((w / totalWeight) * shuffled.length);
          assignments.set(ag.id, shuffled.slice(cursor, cursor + count));
          cursor += count;
        });
      } else {
        shuffled.forEach((acc, idx) => {
          const ag = selected[idx % selected.length];
          assignments.get(ag.id)!.push(acc);
        });
      }
    }

    const preview = selected.map((ag) => {
      const list = assignments.get(ag.id) || [];
      return {
        agentId: ag.id,
        agentName: ag.name,
        count: list.length,
        totalAmount: list.reduce((s, a) => s + a.overdueAmount, 0),
      };
    });

    return { poolCount: pool.length, selected, assignments, preview };
  }

  router.post('/random-allocation/preview', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const { poolCount, preview } = computeRandomDistribution(req);
    res.json({ poolCount, preview });
  });

  router.post('/random-allocation', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const { selected, assignments, preview } = computeRandomDistribution(req);
    if (selected.length === 0) {
      res.status(400).json({ error: 'Select at least one agent' });
      return;
    }
    const totalAssigned = preview.reduce((s, p) => s + p.count, 0);
    if (totalAssigned === 0) {
      res.status(400).json({ error: 'No matching unallocated accounts found' });
      return;
    }

    const now = new Date().toISOString();
    const batchId = `batch-${Date.now()}`;
    const validFrom = typeof req.body.validFrom === 'string' ? req.body.validFrom : now.slice(0, 10);
    const validTo = typeof req.body.validTo === 'string' ? req.body.validTo : '';

    const batch = withTransaction(() => {
      for (const ag of selected) {
        const list = assignments.get(ag.id) || [];
        for (const acc of list) {
          mockDb.batchAllocationHistory.unshift({
            id: `bah-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            batchId,
            accountId: acc.id,
            fromAgentId: acc.agentId,
            fromAgentName: acc.agentName,
            toAgentId: ag.id,
            toAgentName: ag.name,
            fromPortfolioId: acc.portfolioId || '',
            toPortfolioId: acc.portfolioId || '',
            fromAllocationFrom: acc.allocationFrom,
            fromAllocationTo: acc.allocationTo,
          });
          acc.agentId = ag.id;
          acc.agentName = ag.name;
          acc.allocationBatchId = batchId;
          acc.allocationFrom = validFrom;
          if (validTo) acc.allocationTo = validTo;
        }
      }
      const createdBatch: AllocationBatch = {
        id: batchId,
        portfolioId: String(req.body.portfolioId || 'all'),
        agencyId,
        type: 'random',
        paramsJson: { mode: req.body.mode || 'equal', validFrom, validTo, preview },
        accountsCount: totalAssigned,
        status: 'completed',
        createdBy: req.user?.name || 'Admin',
        createdAt: now,
      };
      mockDb.allocationBatches.unshift(createdBatch);
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'random_allocation',
        entity: 'allocation_batch',
        entityId: batchId,
        detailsJson: { accountsCount: totalAssigned },
      });
      return createdBatch;
    });

    io.emit('accounts:allocated', { type: 'random', batchId, count: totalAssigned });
    res.status(201).json({ batch, preview, totalAssigned });
  });

  // ── 3.9 SHUFFLE OR REVERT + BATCH UNDO ───────────────────────────────────
  router.post('/shuffle/preview', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const portfolioId = String(req.body.portfolioId || '');
    const batchId = String(req.body.batchId || '');
    const bucket = String(req.body.bucket || '');
    const dpCode = String(req.body.dpCode || '').toUpperCase();
    const sourceAgentId = String(req.body.sourceAgentId || '');
    const excludedIds = new Set(Array.isArray(req.body.excludedAccountIds) ? (req.body.excludedAccountIds as string[]) : []);
    const matched = mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (!a.agentId) return false;
      if (excludedIds.has(a.id)) return false;
      if (a.status === 'Settled' || a.disposition === 'PAID' || (a.overdueAmount || 0) <= 0) return false;
      if (portfolioId && a.portfolioId !== portfolioId) return false;
      if (batchId && a.allocationBatchId !== batchId) return false;
      if (bucket && a.bucket !== bucket) return false;
      if (sourceAgentId && a.agentId !== sourceAgentId) return false;
      if (dpCode && a.disposition !== dpCode && a.dpCode !== dpCode) return false;
      return true;
    });
    res.json({ count: matched.length });
  });

  router.post('/shuffle', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const portfolioId = String(req.body.portfolioId || '');
    const batchIdFilter = String(req.body.batchId || '');
    const bucket = String(req.body.bucket || '');
    const dpCode = String(req.body.dpCode || '').toUpperCase();
    const sourceAgentId = String(req.body.sourceAgentId || '');
    const excludedIds = new Set(Array.isArray(req.body.excludedAccountIds) ? (req.body.excludedAccountIds as string[]) : []);
    const agentIds = Array.isArray(req.body.agentIds) ? (req.body.agentIds as string[]) : [];
    const agents = getAssignableAgents(agencyId).filter((a) =>
      agentIds.length > 0 ? agentIds.includes(a.id) : true,
    );
    if (agents.length < 2) {
      res.status(400).json({ error: 'At least 2 agents are required to shuffle' });
      return;
    }

    const skipped: Array<{ accountId: string; reason: string }> = [];
    const matched = mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (!a.agentId) return false;
      if (excludedIds.has(a.id)) {
        skipped.push({ accountId: a.id, reason: 'Excluded by admin' });
        return false;
      }
      if (a.status === 'Settled' || a.disposition === 'PAID' || (a.overdueAmount || 0) <= 0) {
        skipped.push({ accountId: a.id, reason: 'Paid/settled account skipped' });
        return false;
      }
      if (portfolioId && a.portfolioId !== portfolioId) return false;
      if (batchIdFilter && a.allocationBatchId !== batchIdFilter) return false;
      if (bucket && a.bucket !== bucket) return false;
      if (sourceAgentId && a.agentId !== sourceAgentId) return false;
      if (dpCode && a.disposition !== dpCode && a.dpCode !== dpCode) return false;
      return true;
    });
    if (matched.length === 0) {
      res.status(400).json({ error: 'No eligible allocated accounts match the filter', skipped });
      return;
    }

    const now = new Date().toISOString();
    const batchId = `batch-${Date.now()}`;
    const shuffled = [...matched].sort(() => Math.random() - 0.5);

    const batch = withTransaction(() => {
      shuffled.forEach((acc, idx) => {
        const prevAgentId = acc.agentId;
        let target = agents[idx % agents.length];
        if (target.id === prevAgentId && agents.length > 1) {
          target = agents[(idx + 1) % agents.length];
        }
        mockDb.batchAllocationHistory.unshift({
          id: `bah-${Date.now()}-${idx}`,
          batchId,
          accountId: acc.id,
          fromAgentId: acc.agentId,
          fromAgentName: acc.agentName,
          toAgentId: target.id,
          toAgentName: target.name,
          fromPortfolioId: acc.portfolioId || '',
          toPortfolioId: acc.portfolioId || '',
        });
        acc.agentId = target.id;
        acc.agentName = target.name;
        acc.allocationBatchId = batchId;
        reassignAccountOpenWork({
          account: acc,
          fromAgentId: prevAgentId,
          toAgentId: target.id,
          toAgentName: target.name,
        });
      });
      const createdBatch: AllocationBatch = {
        id: batchId,
        portfolioId: portfolioId || 'all',
        agencyId,
        type: 'shuffle',
        paramsJson: { bucket, dpCode, agentCount: agents.length },
        accountsCount: shuffled.length,
        status: 'completed',
        createdBy: req.user?.name || 'Admin',
        createdAt: now,
      };
      mockDb.allocationBatches.unshift(createdBatch);
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'shuffle_allocation',
        entity: 'allocation_batch',
        entityId: batchId,
        detailsJson: { accountsCount: shuffled.length, dpCode },
      });
      return createdBatch;
    });

    io.emit('accounts:allocated', { type: 'shuffle', batchId, count: shuffled.length });
    res.status(201).json({ batch, count: shuffled.length, skipped });
  });

  router.get('/shuffle-schedules', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const jobs = mockDb.scheduledShuffleJobs.filter((j) => !agencyId || j.agencyId === agencyId);
    res.json({ schedules: jobs });
  });

  router.post('/shuffle-schedules', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req) || 'ag-1';
    const now = new Date();
    const intervalMinutes = Math.max(5, Number(req.body.intervalMinutes || 60));
    const job = {
      id: `shf-${Date.now()}`,
      agencyId,
      name: sanitizeString(req.body.name || 'Scheduled Shuffle'),
      portfolioId: sanitizeString(req.body.portfolioId || '') || null,
      sourceAgentId: sanitizeString(req.body.sourceAgentId || '') || null,
      dpCodeId: sanitizeString(req.body.dpCodeId || '') || null,
      targetAgentIds: Array.isArray(req.body.targetAgentIds) ? (req.body.targetAgentIds as string[]) : [],
      excludedAccountIds: Array.isArray(req.body.excludedAccountIds) ? (req.body.excludedAccountIds as string[]) : [],
      timezone: sanitizeString(req.body.timezone || 'Asia/Kolkata'),
      intervalMinutes,
      enabled: req.body.enabled !== false,
      ownerUserId: req.user?.sub || 'usr-0',
      ownerName: req.user?.name || 'Admin',
      lastRunAt: null,
      lastResultSummary: null,
      nextRunAt: new Date(now.getTime() + intervalMinutes * 60_000).toISOString(),
      running: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    mockDb.scheduledShuffleJobs.unshift(job);
    saveDatabase();
    res.status(201).json({ schedule: job });
  });

  router.post('/shuffle-schedules/:id/run', authenticate, requireAgencyAdminOnly, (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const job = mockDb.scheduledShuffleJobs.find((j) => j.id === req.params.id);
    if (!job || (agencyId && job.agencyId !== agencyId)) {
      res.status(404).json({ error: 'Scheduled shuffle not found' });
      return;
    }
    if (job.running) {
      res.status(409).json({ error: 'Scheduled shuffle is already running (overlap blocked).' });
      return;
    }
    job.running = true;
    try {
      const agents = getAssignableAgents(job.agencyId).filter((a) =>
        job.targetAgentIds.length > 0 ? job.targetAgentIds.includes(a.id) : true,
      );
      if (agents.length < 2) {
        job.lastResultSummary = 'Skipped: fewer than 2 target agents';
        res.status(400).json({ error: job.lastResultSummary });
        return;
      }
      const matched = mockDb.accounts.filter(
        (a) =>
          (a.agencyId || 'ag-1') === job.agencyId &&
          Boolean(a.agentId) &&
          a.status !== 'Settled' &&
          a.disposition !== 'PAID' &&
          (!job.portfolioId || a.portfolioId === job.portfolioId) &&
          (!job.dpCodeId || a.dpCode === job.dpCodeId || a.disposition === job.dpCodeId) &&
          !job.excludedAccountIds.includes(a.id),
      );
      matched.forEach((acc, idx) => {
        const prev = acc.agentId;
        let target = agents[idx % agents.length];
        if (target.id === prev) target = agents[(idx + 1) % agents.length];
        acc.agentId = target.id;
        acc.agentName = target.name;
        reassignAccountOpenWork({ account: acc, fromAgentId: prev, toAgentId: target.id, toAgentName: target.name });
      });
      job.lastRunAt = new Date().toISOString();
      job.lastResultSummary = `Shuffled ${matched.length} account(s)`;
      job.nextRunAt = new Date(Date.now() + job.intervalMinutes * 60_000).toISOString();
      saveDatabase();
      res.json({ schedule: job, shuffledCount: matched.length });
    } finally {
      job.running = false;
    }
  });

  router.post('/revert/preview', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const portfolioId = String(req.body.portfolioId || '');
    const agentId = String(req.body.agentId || '');
    const batchId = String(req.body.batchId || '');
    const bucket = String(req.body.bucket || '');
    const matched = mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (!a.agentId) return false;
      if (portfolioId && a.portfolioId !== portfolioId) return false;
      if (agentId && a.agentId !== agentId) return false;
      if (batchId && a.allocationBatchId !== batchId) return false;
      if (bucket && a.bucket !== bucket) return false;
      return true;
    });
    res.json({ count: matched.length });
  });

  router.post('/revert', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const portfolioId = String(req.body.portfolioId || '');
    const agentId = String(req.body.agentId || '');
    const batchIdFilter = String(req.body.batchId || '');
    const bucket = String(req.body.bucket || '');

    const matched = mockDb.accounts.filter((a) => {
      if (agencyId && (a.agencyId || 'ag-1') !== agencyId) return false;
      if (!a.agentId) return false;
      if (portfolioId && a.portfolioId !== portfolioId) return false;
      if (agentId && a.agentId !== agentId) return false;
      if (batchIdFilter && a.allocationBatchId !== batchIdFilter) return false;
      if (bucket && a.bucket !== bucket) return false;
      return true;
    });
    if (matched.length === 0) {
      res.status(400).json({ error: 'No allocated accounts match the filter' });
      return;
    }

    const now = new Date().toISOString();
    const batchId = `batch-${Date.now()}`;

    const batch = withTransaction(() => {
      matched.forEach((acc, idx) => {
        mockDb.batchAllocationHistory.unshift({
          id: `bah-${Date.now()}-${idx}`,
          batchId,
          accountId: acc.id,
          fromAgentId: acc.agentId,
          fromAgentName: acc.agentName,
          toAgentId: '',
          toAgentName: 'Unassigned',
          fromPortfolioId: acc.portfolioId || '',
          toPortfolioId: acc.portfolioId || '',
        });
        acc.agentId = '';
        acc.agentName = 'Unassigned';
        acc.allocationBatchId = null;
      });
      const createdBatch: AllocationBatch = {
        id: batchId,
        portfolioId: portfolioId || 'all',
        agencyId,
        type: 'revert',
        paramsJson: { agentId, bucket },
        accountsCount: matched.length,
        status: 'completed',
        createdBy: req.user?.name || 'Admin',
        createdAt: now,
      };
      mockDb.allocationBatches.unshift(createdBatch);
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'revert_allocation',
        entity: 'allocation_batch',
        entityId: batchId,
        detailsJson: { accountsCount: matched.length },
      });
      return createdBatch;
    });

    io.emit('accounts:allocated', { type: 'revert', batchId, count: matched.length });
    res.status(201).json({ batch, count: matched.length });
  });

  router.get('/batches', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const batches = mockDb.allocationBatches.filter((b) => !agencyId || !b.agencyId || b.agencyId === agencyId);
    res.json({ batches });
  });

  router.post('/batches/:id/undo', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const batch = mockDb.allocationBatches.find((b) => b.id === req.params.id);
    if (!batch) {
      res.status(404).json({ error: 'Allocation batch not found' });
      return;
    }
    if (batch.status === 'reverted') {
      res.status(409).json({ error: 'Batch has already been reverted' });
      return;
    }
    const entries = mockDb.batchAllocationHistory.filter((h) => h.batchId === batch.id);
    const now = new Date().toISOString();

    withTransaction(() => {
      for (const e of entries) {
        const acc = mockDb.accounts.find((a) => a.id === e.accountId);
        if (!acc) continue;
        acc.agentId = e.fromAgentId;
        acc.agentName = e.fromAgentName || 'Unassigned';
        if (e.fromPortfolioId) {
          const pf = mockDb.portfolios.find((p) => p.id === e.fromPortfolioId);
          acc.portfolioId = e.fromPortfolioId;
          if (pf) acc.campaign = pf.name;
        }
        acc.allocationBatchId = null;
      }
      batch.status = 'reverted';
      batch.revertedAt = now;
      recordAuditLog({
        userId: req.user?.sub || 'usr-0',
        userName: req.user?.name,
        action: 'undo_batch',
        entity: 'allocation_batch',
        entityId: batch.id,
        detailsJson: { restoredAccounts: entries.length },
      });
    });

    io.emit('accounts:allocated', { type: 'undo_batch', batchId: batch.id });
    res.json({ batch, restoredCount: entries.length });
  });

  // ── 3.7 REVERT POLICY ─────────────────────────────────────────────────────
  router.get('/revert-policies', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const policies = mockDb.revertPolicies.filter((p) => !agencyId || !p.agencyId || p.agencyId === agencyId);
    const runs = mockDb.revertPolicyRuns;
    res.json({ policies, runs });
  });

  router.post('/revert-policies', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const agencyId = getAgencyScope(req);
    const policy: RevertPolicy = {
      id: `rp-${Date.now()}`,
      portfolioId: req.body.portfolioId || null,
      agencyId,
      name: sanitizeString(req.body.name || 'Auto Revert Policy'),
      conditionType: req.body.conditionType || 'no_contact_days',
      threshold: Math.max(1, Number(req.body.threshold) || 7),
      action: req.body.action || 'return_to_pool',
      targetPortfolioId: req.body.targetPortfolioId || null,
      runTime: sanitizeString(req.body.runTime || '23:00'),
      isActive: req.body.isActive !== false,
      lastRunAt: null,
      createdBy: req.user?.name || 'Admin',
      createdAt: new Date().toISOString(),
    };
    mockDb.revertPolicies.unshift(policy);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'create',
      entity: 'revert_policy',
      entityId: policy.id,
      detailsJson: { name: policy.name },
    });
    saveDatabase();
    res.status(201).json({ policy });
  });

  router.patch('/revert-policies/:id', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const policy = mockDb.revertPolicies.find((p) => p.id === req.params.id);
    if (!policy) {
      res.status(404).json({ error: 'Revert policy not found' });
      return;
    }
    if (typeof req.body.name === 'string') policy.name = sanitizeString(req.body.name);
    if (typeof req.body.isActive === 'boolean') policy.isActive = req.body.isActive;
    if (typeof req.body.threshold === 'number') policy.threshold = req.body.threshold;
    if (typeof req.body.runTime === 'string') policy.runTime = sanitizeString(req.body.runTime);
    saveDatabase();
    res.json({ policy });
  });

  router.delete('/revert-policies/:id', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const idx = mockDb.revertPolicies.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Revert policy not found' });
      return;
    }
    mockDb.revertPolicies.splice(idx, 1);
    saveDatabase();
    res.json({ deleted: true });
  });

  router.post('/revert-policies/:id/dry-run', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const policy = mockDb.revertPolicies.find((p) => p.id === req.params.id);
    if (!policy) {
      res.status(404).json({ error: 'Revert policy not found' });
      return;
    }
    const targets = evaluateRevertPolicyAccounts(policy, getAgencyScope(req));
    res.json({ count: targets.length, sample: targets.slice(0, 10).map((a) => a.accountNumber) });
  });

  router.post('/revert-policies/:id/run', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const policy = mockDb.revertPolicies.find((p) => p.id === req.params.id);
    if (!policy) {
      res.status(404).json({ error: 'Revert policy not found' });
      return;
    }
    const result = executeRevertPolicy(policy, req.user?.name || 'Admin', getAgencyScope(req), io);
    res.json(result);
  });

  router.get('/revert-policy-runs/:runId/accounts', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const run = mockDb.revertPolicyRuns.find((r) => r.id === req.params.runId);
    if (!run) {
      res.status(404).json({ error: 'Policy run not found' });
      return;
    }
    const idSet = new Set(run.affectedAccountIds);
    const accounts = mockDb.accounts.filter((a) => idSet.has(a.id));
    res.json({ accounts });
  });

  // ── 3.11 DATA VISIBILITY ─────────────────────────────────────────────────
  router.get('/data-visibility', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const portfolioId = typeof req.query.portfolioId === 'string' && req.query.portfolioId ? req.query.portfolioId : null;
    const rules = mockDb.dataVisibilityRules.filter((r) => (r.portfolioId || null) === portfolioId);
    res.json({ rules });
  });

  router.put('/data-visibility', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const portfolioId = typeof req.body.portfolioId === 'string' && req.body.portfolioId ? req.body.portfolioId : null;
    const rulesInput = Array.isArray(req.body.rules) ? req.body.rules : [];

    mockDb.dataVisibilityRules = mockDb.dataVisibilityRules.filter((r) => (r.portfolioId || null) !== portfolioId);
    for (const r of rulesInput) {
      if (!r.roleOrUser || !r.fieldName) continue;
      mockDb.dataVisibilityRules.push({
        id: `dvr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roleOrUser: String(r.roleOrUser),
        portfolioId,
        fieldName: String(r.fieldName),
        visibility: r.visibility === 'mask' || r.visibility === 'hide' ? r.visibility : 'show',
      });
    }
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'update_data_visibility',
      entity: 'data_visibility',
      entityId: portfolioId || 'global',
      detailsJson: { count: rulesInput.length },
    });
    saveDatabase();
    res.json({ rules: mockDb.dataVisibilityRules.filter((r) => (r.portfolioId || null) === portfolioId) });
  });

  // ── 3.12 CAMPAIGN FORMAT ─────────────────────────────────────────────────
  router.get('/campaign-formats', authenticate, (_req, res) => {
    res.json({ formats: mockDb.campaignFormats });
  });

  router.post('/campaign-formats', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const now = new Date().toISOString();
    const fmt: CampaignFormat = {
      id: `cf-${Date.now()}`,
      name: sanitizeString(req.body.name || 'Untitled Template'),
      channel: req.body.channel || 'SMS',
      templateBody: String(req.body.templateBody || ''),
      variablesJson: Array.isArray(req.body.variablesJson) ? req.body.variablesJson : [],
      isActive: req.body.isActive !== false,
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    mockDb.campaignFormats.unshift(fmt);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'create',
      entity: 'campaign_format',
      entityId: fmt.id,
    });
    saveDatabase();
    res.status(201).json({ format: fmt });
  });

  router.patch('/campaign-formats/:id', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const fmt = mockDb.campaignFormats.find((f) => f.id === req.params.id);
    if (!fmt) {
      res.status(404).json({ error: 'Campaign format not found' });
      return;
    }
    if (typeof req.body.name === 'string') fmt.name = sanitizeString(req.body.name);
    if (typeof req.body.channel === 'string') fmt.channel = req.body.channel;
    if (typeof req.body.templateBody === 'string') fmt.templateBody = req.body.templateBody;
    if (Array.isArray(req.body.variablesJson)) fmt.variablesJson = req.body.variablesJson;
    if (typeof req.body.isActive === 'boolean') fmt.isActive = req.body.isActive;
    fmt.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json({ format: fmt });
  });

  router.delete('/campaign-formats/:id', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const idx = mockDb.campaignFormats.findIndex((f) => f.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Campaign format not found' });
      return;
    }
    mockDb.campaignFormats.splice(idx, 1);
    saveDatabase();
    res.json({ deleted: true });
  });

  // ── 3.13 MANUAL FORMAT ───────────────────────────────────────────────────
  router.get('/manual-formats', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    res.json({ formats: mockDb.manualFormats });
  });

  router.post('/manual-formats', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const now = new Date().toISOString();
    const fmt: ManualFormat = {
      id: `mf-${Date.now()}`,
      name: sanitizeString(req.body.name || 'Standard Format'),
      portfolioId: req.body.portfolioId || null,
      columnsJson: Array.isArray(req.body.columnsJson) ? req.body.columnsJson : [],
      isActive: req.body.isActive !== false,
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };
    mockDb.manualFormats.unshift(fmt);
    recordAuditLog({
      userId: req.user?.sub || 'usr-0',
      userName: req.user?.name,
      action: 'create',
      entity: 'manual_format',
      entityId: fmt.id,
    });
    saveDatabase();
    res.status(201).json({ format: fmt });
  });

  router.patch('/manual-formats/:id', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const fmt = mockDb.manualFormats.find((f) => f.id === req.params.id);
    if (!fmt) {
      res.status(404).json({ error: 'Manual format not found' });
      return;
    }
    if (typeof req.body.name === 'string') fmt.name = sanitizeString(req.body.name);
    if (req.body.portfolioId !== undefined) fmt.portfolioId = req.body.portfolioId || null;
    if (Array.isArray(req.body.columnsJson)) fmt.columnsJson = req.body.columnsJson;
    if (typeof req.body.isActive === 'boolean') fmt.isActive = req.body.isActive;
    fmt.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json({ format: fmt });
  });

  router.delete('/manual-formats/:id', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const idx = mockDb.manualFormats.findIndex((f) => f.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Manual format not found' });
      return;
    }
    mockDb.manualFormats.splice(idx, 1);
    saveDatabase();
    res.json({ deleted: true });
  });

  // ── AUDIT LOGS ────────────────────────────────────────────────────────────
  router.get('/audit-logs', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    res.json({ logs: mockDb.auditLogs.slice(0, 200) });
  });

  return router;
}
