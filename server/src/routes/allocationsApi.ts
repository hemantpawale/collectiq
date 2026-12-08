import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase, snapshotDatabase } from '../data/persistence.ts';
import { AuthedRequest, authenticate, requireActiveSubscription, requireRole } from '../middleware/auth.ts';
import {
  checkAccountAccessAndExpiry,
  checkPortfolioWriteAccess,
  formatDdmmyyyy,
  getAccountAllocationDate,
  getActiveGrantsForActor,
  getCurrentMonthBoundsIST,
  getRollingWindowBoundsIST,
  PolicyActor,
  queryScopedAllocations,
  recordAllocationAudit,
  resolveEffectiveWindow,
  resolvePolicyRole,
} from '../services/allocationPolicy.ts';
import { Account, DispositionCode } from '../types.ts';

const router = Router();

const heavyOpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many upload/export requests. Please wait a minute.' },
});

function toActor(req: AuthedRequest): PolicyActor {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  return {
    sub: req.user?.sub || '',
    email: req.user?.email || '',
    role: user?.role || req.user?.role || 'Employee',
    name: user?.name || req.user?.name || 'User',
    agencyId: user ? user.agencyId : req.user?.agencyId ?? null,
  };
}

function getClientIp(req: AuthedRequest): string | null {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null;
}

// 1. GET /api/allocations
router.get('/allocations', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const q = req.query;
  const numOpt = (v: unknown) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

  const result = queryScopedAllocations(actor, {
    portfolioId: typeof q.portfolioId === 'string' ? q.portfolioId : undefined,
    campaign: typeof q.campaign === 'string' ? q.campaign : undefined,
    agencyId: typeof q.agencyId === 'string' ? q.agencyId : undefined,
    dateFrom: typeof q.dateFrom === 'string' ? q.dateFrom : undefined,
    dateTo: typeof q.dateTo === 'string' ? q.dateTo : undefined,
    assignedTo: typeof q.assignedTo === 'string' ? q.assignedTo : undefined,
    status: typeof q.status === 'string' ? q.status : undefined,
    bucket: typeof q.bucket === 'string' ? q.bucket : undefined,
    dpdMin: numOpt(q.dpdMin),
    dpdMax: numOpt(q.dpdMax),
    overdueMin: numOpt(q.overdueMin),
    overdueMax: numOpt(q.overdueMax),
    cityState: typeof q.cityState === 'string' ? q.cityState : undefined,
    disposition: typeof q.disposition === 'string' ? q.disposition : undefined,
    ptpFrom: typeof q.ptpFrom === 'string' ? q.ptpFrom : undefined,
    ptpTo: typeof q.ptpTo === 'string' ? q.ptpTo : undefined,
    feedbackStatus:
      q.feedbackStatus === 'given' || q.feedbackStatus === 'not_given' ? q.feedbackStatus : '',
    uploadBatchId: typeof q.uploadBatchId === 'string' ? q.uploadBatchId : undefined,
    includeGranted: q.includeGranted === 'true' || q.includeGranted === '1',
    includeDeleted: q.includeDeleted === 'true' || q.includeDeleted === '1',
    search: typeof q.search === 'string' ? q.search : undefined,
    sortBy: typeof q.sortBy === 'string' ? q.sortBy : undefined,
    sortDir: q.sortDir === 'asc' ? 'asc' : 'desc',
    page: numOpt(q.page) || 1,
    pageSize: numOpt(q.pageSize) || 15,
  });

  if (result.error) {
    res.status(result.statusCode || 403).json({
      error: result.error,
      code: result.errorCode,
      windowInfo: result.windowInfo,
      portfolioExpired: result.portfolioExpired,
      selectedPortfolio: result.selectedPortfolio,
    });
    return;
  }

  const roleKey = resolvePolicyRole(actor.role);
  if (process.env.NODE_ENV !== 'test') {
    console.log(
      JSON.stringify({
        event: 'allocations_query',
        portfolioId: typeof q.portfolioId === 'string' && q.portfolioId ? q.portfolioId : 'all',
        userId: actor.sub,
        role: roleKey,
        dateFrom: result.windowInfo.effectiveFrom,
        dateTo: result.windowInfo.effectiveTo,
        rowCount: result.total,
      }),
    );
  }
  const agents = mockDb.users
    .filter((u) => u.active && (roleKey === 'SUPER_ADMIN' || roleKey === 'ADMIN' || u.agencyId === actor.agencyId))
    .map((u) => ({ id: u.id, name: u.name, role: u.role, team: u.team }));
  const agencies =
    roleKey === 'SUPER_ADMIN' || roleKey === 'ADMIN'
      ? mockDb.agencies.map((a) => ({ id: a.id, agencyName: a.agencyName }))
      : [];
  const uploadBatches = mockDb.uploadJobs
    .filter((j) => roleKey === 'SUPER_ADMIN' || roleKey === 'ADMIN' || j.agencyId === actor.agencyId)
    .slice(0, 50)
    .map((j) => ({ id: j.id, fileName: j.fileName, createdAt: j.createdAt }));

  res.json({
    items: result.items,
    total: result.total,
    page: result.page,
    totalPages: result.totalPages,
    windowInfo: result.windowInfo,
    activeGrantsCount: result.activeGrantsCount,
    portfolioExpired: result.portfolioExpired,
    portfolioStats: result.portfolioStats,
    selectedPortfolio: result.selectedPortfolio,
    permissions: {
      roleKey,
      ...mockDb.allocationPermissions,
    },
    agents,
    agencies,
    uploadBatches,
  });
});

// 2. GET /api/allocations/template
router.get('/allocations/template', authenticate, (_req, res) => {
  const headers = [
    'account_no',
    'customer_name',
    'mobile',
    'alt_mobile',
    'address',
    'city',
    'state',
    'pincode',
    'product',
    'loan_amount',
    'outstanding',
    'overdue_amount',
    'dpd',
    'bucket',
    'emi_amount',
    'due_date',
    'allocation_date',
    'assigned_to',
    'portfolio_id',
  ];
  const sample = [
    'LN-2026-1001',
    'Aarav Sharma',
    '9876543210',
    '9876543211',
    '14 MG Road',
    'Bengaluru',
    'Karnataka',
    '560001',
    'Personal Loan',
    '250000',
    '185000',
    '42500',
    '65',
    '61-90',
    '8500',
    '2026-12-15',
    new Date().toISOString().slice(0, 10),
    '',
    '',
  ];
  const csv = `${headers.join(',')}\n${sample.join(',')}\n`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="solvance-allocations-template.csv"');
  res.send(csv);
});

// 3. GET /api/allocations/export
router.get('/allocations/export', authenticate, requireActiveSubscription, heavyOpLimiter, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);

  if (roleKey === 'EMPLOYEE' && !mockDb.allocationPermissions.employeeExportEnabled) {
    res.status(403).json({ error: 'Export is disabled for Employees by Super Admin policy.' });
    return;
  }

  const q = req.query;
  const includeGranted = q.includeGranted === 'true' || q.includeGranted === '1';
  if (includeGranted && roleKey === 'AGENCY') {
    const grants = getActiveGrantsForActor(actor);
    const hasExportGrant = grants.some((g) => g.accessMode === 'VIEW_EXPORT');
    if (!hasExportGrant && grants.length > 0) {
      res.status(403).json({ error: 'Granted archived data is VIEW_ONLY and cannot be exported.' });
      return;
    }
  }

  const result = queryScopedAllocations(actor, {
    portfolioId: typeof q.portfolioId === 'string' ? q.portfolioId : undefined,
    agencyId: typeof q.agencyId === 'string' ? q.agencyId : undefined,
    dateFrom: typeof q.dateFrom === 'string' ? q.dateFrom : undefined,
    dateTo: typeof q.dateTo === 'string' ? q.dateTo : undefined,
    search: typeof q.search === 'string' ? q.search : undefined,
    includeGranted,
    page: 1,
    pageSize: 5000,
  });

  if (result.error) {
    res.status(result.statusCode || 403).json({ error: result.error });
    return;
  }

  const includeFeedback = q.includeFeedback === 'true' || q.includeFeedback === '1';
  const rows = result.items.map((item) => ({
    accountNo: item.accountNumber,
    customerName: item.customerName,
    mobile: item.phone,
    city: item.city,
    state: item.state || '',
    bucket: item.bucket,
    dpd: item.dpd,
    principalAmount: item.principalAmount,
    overdueAmount: item.overdueAmount,
    allocationDate: item.allocationDate,
    assignedTo: item.agentName || item.fosName || 'Unassigned',
    disposition: item.disposition,
    status: item.status,
    granted: item.isGranted ? 'Yes' : 'No',
    ...(includeFeedback
      ? {
          latestFeedback: item.latestFeedback?.remarks || '',
          feedbackBy: item.latestFeedback?.employeeName || '',
        }
      : {}),
  }));

  recordAllocationAudit({
    actor,
    action: 'allocations_exported',
    entity: 'allocation_export',
    entityId: `exp-${Date.now()}`,
    ip: getClientIp(req),
    detailsJson: {
      rowCount: rows.length,
      dateFrom: result.windowInfo.effectiveFrom,
      dateTo: result.windowInfo.effectiveTo,
      includeGranted,
    },
  });
  saveDatabase();

  res.json({ rows, total: rows.length, windowInfo: result.windowInfo });
});

// 4. POST /api/allocations (Single Add)
const addAllocationSchema = z.object({
  agencyId: z.string().optional().nullable(),
  portfolioId: z.string().optional().nullable(),
  campaign: z.string().optional(),
  accountNumber: z.string().min(2).max(64),
  customerName: z.string().min(2).max(160),
  phone: z.string().min(8).max(24),
  altPhone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  product: z.string().optional(),
  principalAmount: z.number().nonnegative().default(0),
  outstanding: z.number().nonnegative().optional(),
  overdueAmount: z.number().nonnegative().default(0),
  emiAmount: z.number().nonnegative().optional(),
  dpd: z.number().int().nonnegative().default(0),
  bucket: z.string().default('0-30'),
  dueDate: z.string().optional(),
  allocationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  assignedTo: z.string().optional(),
});

router.post('/allocations', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    res.status(403).json({ error: 'Employees have view-only access and cannot add allocations.' });
    return;
  }
  if (roleKey === 'ADMIN' && !mockDb.allocationPermissions.adminEditDeleteEnabled) {
    res.status(403).json({ error: 'Admin add/edit is disabled by Super Admin permission matrix.' });
    return;
  }

  const parsed = addAllocationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid allocation payload', issues: parsed.error.issues });
    return;
  }

  const d = parsed.data;
  const writeCheck = checkPortfolioWriteAccess(actor, d.portfolioId);
  if (!writeCheck.allowed) {
    res.status(writeCheck.status || 409).json({ error: writeCheck.error, code: writeCheck.code });
    return;
  }
  const targetAgencyId = roleKey === 'AGENCY' ? actor.agencyId : d.agencyId ?? actor.agencyId;
  if (roleKey === 'AGENCY') {
    const rolling = getRollingWindowBoundsIST(mockDb.allocationPermissions.maxMonthsAgency || 6);
    if (d.allocationDate < rolling.dateFrom || d.allocationDate > rolling.dateTo) {
      res.status(403).json({
        error: `Allocation date must fall inside the allowed ${mockDb.allocationPermissions.maxMonthsAgency}-month window (${formatDdmmyyyy(rolling.dateFrom)} → ${formatDdmmyyyy(rolling.dateTo)}).`,
      });
      return;
    }
  }

  const assignee = d.assignedTo ? mockDb.users.find((u) => u.id === d.assignedTo) : undefined;
  const portfolio = d.portfolioId ? mockDb.portfolios.find((p) => p.id === d.portfolioId) : undefined;
  const now = new Date().toISOString();
  const acc: Account = {
    id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    agencyId: targetAgencyId,
    portfolioId: d.portfolioId || undefined,
    accountNumber: d.accountNumber.trim(),
    customerName: d.customerName.trim(),
    crNumber: `CR-${Date.now().toString().slice(-6)}`,
    phone: d.phone.trim(),
    altPhone: d.altPhone?.trim() || '',
    email: '',
    address: d.address?.trim() || '',
    city: d.city?.trim() || '',
    state: d.state?.trim() || '',
    pincode: d.pincode?.trim() || '',
    product: d.product?.trim() || portfolio?.productType || 'Personal Loan',
    source: 'Manual',
    campaign: d.campaign?.trim() || portfolio?.name || 'General',
    group: 'Standard',
    bucket: d.bucket,
    tcl: 'Standard',
    fosId: '',
    fosName: '',
    agentId: assignee?.id || '',
    agentName: assignee?.name || '',
    principalAmount: d.principalAmount,
    outstanding: d.outstanding ?? d.principalAmount,
    overdueAmount: d.overdueAmount,
    emiAmount: d.emiAmount ?? 0,
    ptpAmount: 0,
    dpd: d.dpd,
    disposition: 'NC',
    dpCode: 'NC',
    vintage: '0-3M',
    dueDate: d.dueDate || d.allocationDate,
    allocationDate: d.allocationDate,
    allocationFrom: d.allocationDate,
    allocationTo: d.allocationDate,
    lastContactedAt: '',
    nextFollowUpAt: '',
    uploadedBy: actor.sub,
    createdAt: now,
    updatedAt: now,
    status: 'Active',
  };

  mockDb.accounts.unshift(acc);
  recordAllocationAudit({
    actor,
    action: 'allocation_created',
    entity: 'allocation',
    entityId: acc.id,
    afterJson: { accountNumber: acc.accountNumber, allocationDate: acc.allocationDate, agencyId: acc.agencyId },
    ip: getClientIp(req),
  });
  saveDatabase();
  res.status(201).json({ allocation: acc });
});

// 5. PUT /api/allocations/:id
router.put('/allocations/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    res.status(403).json({ error: 'Employees cannot edit allocation records. Use Add Feedback instead.' });
    return;
  }
  if (roleKey === 'ADMIN' && !mockDb.allocationPermissions.adminEditDeleteEnabled) {
    res.status(403).json({ error: 'Admin edit is disabled by Super Admin policy.' });
    return;
  }

  const acc = mockDb.accounts.find((a) => a.id === req.params.id && !a.deletedAt);
  if (!acc) {
    res.status(404).json({ error: 'Allocation record not found' });
    return;
  }
  const accessCheck = checkAccountAccessAndExpiry(actor, acc, 'edit');
  if (!accessCheck.allowed) {
    res.status(accessCheck.status || 403).json({ error: accessCheck.error, code: accessCheck.code });
    return;
  }
  if (roleKey === 'AGENCY') {
    const rolling = getRollingWindowBoundsIST(mockDb.allocationPermissions.maxMonthsAgency || 6);
    if (getAccountAllocationDate(acc) < rolling.dateFrom) {
      res.status(403).json({ error: 'Granted archived records are read-only for Agency.' });
      return;
    }
  }

  const before = { ...acc };
  const allowedFields = [
    'customerName',
    'phone',
    'altPhone',
    'address',
    'city',
    'state',
    'pincode',
    'bucket',
    'dpd',
    'overdueAmount',
    'principalAmount',
    'status',
    'allocationDate',
  ] as const;
  for (const key of allowedFields) {
    if (req.body[key] !== undefined) {
      (acc as unknown as Record<string, unknown>)[key] = req.body[key];
    }
  }
  if (typeof req.body.assignedTo === 'string') {
    const assignee = mockDb.users.find((u) => u.id === req.body.assignedTo);
    acc.agentId = assignee?.id || '';
    acc.agentName = assignee?.name || '';
  }
  acc.updatedAt = new Date().toISOString();

  recordAllocationAudit({
    actor,
    action: 'allocation_updated',
    entity: 'allocation',
    entityId: acc.id,
    beforeJson: { customerName: before.customerName, overdueAmount: before.overdueAmount, agentId: before.agentId },
    afterJson: { customerName: acc.customerName, overdueAmount: acc.overdueAmount, agentId: acc.agentId },
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ allocation: acc });
});

// 6. DELETE /api/allocations/:id (Soft delete only)
router.delete('/allocations/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    res.status(403).json({ error: 'Employees cannot delete allocation records.' });
    return;
  }
  if (roleKey === 'ADMIN' && !mockDb.allocationPermissions.adminEditDeleteEnabled) {
    res.status(403).json({ error: 'Admin delete is disabled by Super Admin policy.' });
    return;
  }

  const acc = mockDb.accounts.find((a) => a.id === req.params.id && !a.deletedAt);
  if (!acc) {
    res.status(404).json({ error: 'Allocation record not found' });
    return;
  }
  const delAccessCheck = checkAccountAccessAndExpiry(actor, acc, 'delete');
  if (!delAccessCheck.allowed) {
    res.status(delAccessCheck.status || 403).json({ error: delAccessCheck.error, code: delAccessCheck.code });
    return;
  }
  if (roleKey === 'AGENCY') {
    const rolling = getRollingWindowBoundsIST(mockDb.allocationPermissions.maxMonthsAgency || 6);
    if (getAccountAllocationDate(acc) < rolling.dateFrom) {
      res.status(403).json({ error: 'Granted archived records are read-only and cannot be deleted.' });
      return;
    }
  }

  acc.deletedAt = new Date().toISOString();
  acc.deletedBy = actor.sub;
  acc.deletionReason = typeof req.body?.reason === 'string' ? req.body.reason : 'User removed allocation';
  recordAllocationAudit({
    actor,
    action: 'allocation_soft_deleted',
    entity: 'allocation',
    entityId: acc.id,
    beforeJson: { accountNumber: acc.accountNumber, status: acc.status },
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ ok: true, id: acc.id });
});

// 7. POST /api/allocations/:id/restore (Super Admin restore)
router.post('/allocations/:id/restore', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const acc = mockDb.accounts.find((a) => a.id === req.params.id && a.deletedAt);
  if (!acc) {
    res.status(404).json({ error: 'Soft-deleted allocation not found' });
    return;
  }
  acc.deletedAt = null;
  acc.deletedBy = null;
  acc.deletionReason = null;
  acc.updatedAt = new Date().toISOString();
  recordAllocationAudit({
    actor,
    action: 'allocation_restored',
    entity: 'allocation',
    entityId: acc.id,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ ok: true, allocation: acc });
});

// 8. POST /api/allocations/:id/feedback
const feedbackSchema = z.object({
  callStatus: z.string().min(1).max(64).default('Connected'),
  disposition: z.enum(['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP']),
  remarks: z.string().min(1).max(1000),
  ptpDate: z.string().optional().nullable(),
  ptpAmount: z.number().nonnegative().optional().nullable(),
  nextFollowupAt: z.string().optional().nullable(),
});

router.post('/allocations/:id/feedback', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const acc = mockDb.accounts.find((a) => a.id === req.params.id && !a.deletedAt);
  if (!acc) {
    res.status(404).json({ error: 'Allocation record not found' });
    return;
  }
  const fbAccessCheck = checkAccountAccessAndExpiry(actor, acc, 'feedback');
  if (!fbAccessCheck.allowed) {
    res.status(fbAccessCheck.status || 403).json({ error: fbAccessCheck.error, code: fbAccessCheck.code });
    return;
  }

  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback payload' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  const fb = {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    allocationId: acc.id,
    employeeId: actor.sub,
    employeeName: actor.name,
    callStatus: d.callStatus,
    disposition: d.disposition as DispositionCode,
    remarks: d.remarks.trim(),
    ptpDate: d.ptpDate || null,
    ptpAmount: d.ptpAmount ?? null,
    nextFollowupAt: d.nextFollowupAt || d.ptpDate || null,
    createdAt: now,
  };
  mockDb.allocationFeedback.push(fb);

  acc.disposition = d.disposition as DispositionCode;
  acc.dpCode = d.disposition;
  acc.lastContactedAt = now;
  if (d.ptpAmount) acc.ptpAmount = d.ptpAmount;
  if (d.nextFollowupAt || d.ptpDate) acc.nextFollowUpAt = d.nextFollowupAt || d.ptpDate || acc.nextFollowUpAt;

  mockDb.notes.unshift({
    id: `note-${Date.now()}`,
    accountId: acc.id,
    author: actor.name,
    content: `[${d.disposition}] ${d.remarks.trim()}`,
    createdAt: now,
  });
  if (d.disposition === 'PTP' && d.ptpDate) {
    mockDb.ptpHistory.unshift({
      id: `ptp-${Date.now()}`,
      accountId: acc.id,
      type: 'PTP',
      amount: d.ptpAmount || 0,
      promisedDate: d.ptpDate,
      mode: 'UPI',
      status: 'Open',
      createdBy: actor.name,
      createdAt: now,
    });
  }

  recordAllocationAudit({
    actor,
    action: 'allocation_feedback_added',
    entity: 'allocation_feedback',
    entityId: fb.id,
    afterJson: { allocationId: acc.id, disposition: d.disposition },
    ip: getClientIp(req),
  });
  saveDatabase();
  res.status(201).json({ feedback: fb, account: acc });
});

// 9. POST /api/allocations/upload (Validated bulk upload with duplicate strategy)
const uploadSchema = z.object({
  fileName: z.string().default('upload.csv'),
  agencyId: z.string().optional().nullable(),
  portfolioId: z.string().optional().nullable(),
  duplicateMode: z.enum(['skip', 'update', 'reject']).default('skip'),
  rows: z.array(z.record(z.unknown())).min(1).max(10000),
});

function handleBulkUpload(req: AuthedRequest, res: import('express').Response): void {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE' || (roleKey === 'ADMIN' && !mockDb.allocationPermissions.adminEditDeleteEnabled)) {
    res.status(403).json({ error: 'Upload is not permitted for your role.' });
    return;
  }

  const parsed = uploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid upload payload' });
    return;
  }

  const { fileName, duplicateMode, rows, portfolioId } = parsed.data;
  const writeCheck = checkPortfolioWriteAccess(actor, portfolioId);
  if (!writeCheck.allowed) {
    res.status(writeCheck.status || 409).json({ error: writeCheck.error, code: writeCheck.code });
    return;
  }
  const targetAgencyId = roleKey === 'AGENCY' ? actor.agencyId : parsed.data.agencyId ?? actor.agencyId;
  const rolling = getRollingWindowBoundsIST(mockDb.allocationPermissions.maxMonthsAgency || 6);
  const batchId = `batch-${Date.now()}`;
  const now = new Date().toISOString();

  let successRows = 0;
  const errors: { row: number; accountNo?: string; field?: string; message: string }[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const rowNum = i + 1;
    const accountNo = String(r.account_no ?? r.accountNumber ?? '').trim();
    const customerName = String(r.customer_name ?? r.customerName ?? '').trim();
    const phone = String(r.mobile ?? r.phone ?? '').trim();
    const allocDate = String(r.allocation_date ?? r.allocationDate ?? now.slice(0, 10)).slice(0, 10);

    if (!accountNo || !customerName || !phone) {
      errors.push({ row: rowNum, accountNo, message: 'Missing mandatory account_no, customer_name, or mobile' });
      continue;
    }
    if (!/^\+?\d{10,13}$/.test(phone.replace(/[\s-]/g, ''))) {
      errors.push({ row: rowNum, accountNo, field: 'mobile', message: 'Invalid mobile format' });
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(allocDate)) {
      errors.push({ row: rowNum, accountNo, field: 'allocation_date', message: 'Invalid date format (expected YYYY-MM-DD)' });
      continue;
    }
    if (roleKey === 'AGENCY' && (allocDate < rolling.dateFrom || allocDate > rolling.dateTo)) {
      errors.push({
        row: rowNum,
        accountNo,
        field: 'allocation_date',
        message: `Date ${allocDate} outside allowed 6-month window (${rolling.dateFrom} to ${rolling.dateTo})`,
      });
      continue;
    }

    const existing = mockDb.accounts.find(
      (a) => !a.deletedAt && a.accountNumber.toLowerCase() === accountNo.toLowerCase() && a.agencyId === targetAgencyId,
    );
    if (existing) {
      if (duplicateMode === 'skip') {
        continue;
      }
      if (duplicateMode === 'reject') {
        errors.push({ row: rowNum, accountNo, field: 'account_no', message: 'Duplicate account_no rejected' });
        continue;
      }
      // update
      existing.customerName = customerName;
      existing.phone = phone;
      existing.overdueAmount = Number(r.overdue_amount ?? r.overdueAmount ?? existing.overdueAmount) || 0;
      existing.dpd = Number(r.dpd ?? existing.dpd) || 0;
      existing.bucket = String(r.bucket ?? existing.bucket);
      existing.allocationDate = allocDate;
      existing.updatedAt = now;
      successRows += 1;
      continue;
    }

    mockDb.accounts.unshift({
      id: `acc-${Date.now()}-${i}`,
      agencyId: targetAgencyId,
      portfolioId: String(r.portfolio_id ?? portfolioId ?? '') || undefined,
      accountNumber: accountNo,
      customerName,
      crNumber: `CR-${Date.now().toString().slice(-6)}`,
      phone,
      altPhone: String(r.alt_mobile ?? r.altPhone ?? ''),
      email: '',
      address: String(r.address ?? ''),
      city: String(r.city ?? ''),
      state: String(r.state ?? ''),
      pincode: String(r.pincode ?? ''),
      product: String(r.product ?? 'Personal Loan'),
      source: 'Bulk Upload',
      campaign: String(r.campaign ?? 'Uploaded Portfolio'),
      group: 'Standard',
      bucket: String(r.bucket ?? '0-30'),
      tcl: 'Standard',
      fosId: '',
      fosName: '',
      agentId: String(r.assigned_to ?? ''),
      agentName: '',
      principalAmount: Number(r.loan_amount ?? r.principalAmount ?? 0) || 0,
      outstanding: Number(r.outstanding ?? 0) || 0,
      overdueAmount: Number(r.overdue_amount ?? r.overdueAmount ?? 0) || 0,
      emiAmount: Number(r.emi_amount ?? 0) || 0,
      ptpAmount: 0,
      dpd: Number(r.dpd ?? 0) || 0,
      disposition: 'NC',
      dpCode: 'NC',
      vintage: '0-3M',
      dueDate: String(r.due_date ?? allocDate),
      allocationDate: allocDate,
      allocationFrom: allocDate,
      allocationTo: allocDate,
      lastContactedAt: '',
      nextFollowUpAt: '',
      uploadedBy: actor.sub,
      uploadBatchId: batchId,
      createdAt: now,
      updatedAt: now,
      status: 'Active',
    });
    successRows += 1;
  }

  const job = {
    id: batchId,
    type: 'add_accounts' as const,
    portfolioId: portfolioId || undefined,
    fileName,
    totalRows: rows.length,
    processedRows: rows.length,
    successRows,
    failedRows: errors.length,
    errors,
    status: 'completed' as const,
    createdBy: actor.name,
    createdAt: now,
    agencyId: targetAgencyId,
  };
  mockDb.uploadJobs.unshift(job as typeof mockDb.uploadJobs[number]);

  recordAllocationAudit({
    actor,
    action: 'allocations_bulk_uploaded',
    entity: 'upload_batch',
    entityId: batchId,
    ip: getClientIp(req),
    detailsJson: { fileName, totalRows: rows.length, successRows, failedRows: errors.length },
  });
  saveDatabase();
  res.status(201).json({ batch: job });
}

router.post('/allocations/upload', authenticate, requireActiveSubscription, heavyOpLimiter, handleBulkUpload);
router.post('/portfolios/:id/upload', authenticate, requireActiveSubscription, heavyOpLimiter, (req: AuthedRequest, res) => {
  req.body = { ...(req.body || {}), portfolioId: req.params.id };
  handleBulkUpload(req, res);
});

// 10. Allocation Windows (GET / PUT)
router.get('/allocation-windows', authenticate, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  const info = resolveEffectiveWindow(actor, undefined, undefined, undefined, false);
  const windows =
    roleKey === 'ADMIN' || roleKey === 'SUPER_ADMIN'
      ? mockDb.allocationWindows
      : mockDb.allocationWindows.filter((w) => w.scope === 'GLOBAL' || w.scopeId === actor.agencyId);
  res.json({ windows, effectiveWindow: info });
});

router.put('/allocation-windows', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const schema = z.object({
    scope: z.enum(['GLOBAL', 'PORTFOLIO', 'AGENCY']),
    scopeId: z.string().nullable().optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    locked: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.dateTo < parsed.data.dateFrom) {
    res.status(400).json({ error: 'Valid Date From <= Date To is required.' });
    return;
  }
  const d = parsed.data;
  if (d.scope === 'AGENCY') {
    const rolling = getRollingWindowBoundsIST(mockDb.allocationPermissions.maxMonthsAgency || 6);
    if (d.dateFrom < rolling.dateFrom) {
      res.status(400).json({
        error: `Agency window cannot exceed ${mockDb.allocationPermissions.maxMonthsAgency} months (earliest ${formatDdmmyyyy(rolling.dateFrom)}).`,
      });
      return;
    }
  }
  const now = new Date().toISOString();
  const existing = mockDb.allocationWindows.find(
    (w) => w.scope === d.scope && (w.scopeId || null) === (d.scopeId || null),
  );
  if (existing) {
    existing.dateFrom = d.dateFrom;
    existing.dateTo = d.dateTo;
    existing.locked = d.locked;
    existing.setBy = actor.sub;
    existing.updatedAt = now;
  } else {
    mockDb.allocationWindows.push({
      id: `win-${Date.now()}`,
      scope: d.scope,
      scopeId: d.scopeId || null,
      dateFrom: d.dateFrom,
      dateTo: d.dateTo,
      locked: d.locked,
      maxMonthsAgency: mockDb.allocationPermissions.maxMonthsAgency,
      setBy: actor.sub,
      updatedAt: now,
    });
  }
  recordAllocationAudit({
    actor,
    action: 'allocation_window_updated',
    entity: 'allocation_window',
    entityId: `${d.scope}:${d.scopeId || 'ALL'}`,
    afterJson: d,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ windows: mockDb.allocationWindows });
});

// 11. Data Requests (POST / GET / PATCH decision)
router.get('/data-requests', authenticate, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  const list =
    roleKey === 'SUPER_ADMIN'
      ? mockDb.dataRequests
      : mockDb.dataRequests.filter((r) => r.requestedBy === actor.sub || (actor.agencyId && r.agencyId === actor.agencyId));
  res.json({ requests: list });
});

router.post('/data-requests', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    res.status(403).json({ error: 'Employees cannot request archived data.' });
    return;
  }
  const schema = z.object({
    requestType: z.enum(['OLD_DATA', 'EXPIRY_EXTENSION']).default('OLD_DATA'),
    portfolioId: z.string().nullable().optional(),
    agencyId: z.string().nullable().optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    requestedExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    reason: z.string().min(5).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || (parsed.data.dateFrom && parsed.data.dateTo && parsed.data.dateTo < parsed.data.dateFrom)) {
    res.status(400).json({ error: 'Valid portfolio, date range, and reason (min 5 chars) are required.' });
    return;
  }
  const d = parsed.data;
  const curBounds = getCurrentMonthBoundsIST();
  const effDateFrom = d.dateFrom || curBounds.dateFrom;
  const effDateTo = d.dateTo || d.requestedExpiryDate || curBounds.dateTo;
  if (d.requestType === 'EXPIRY_EXTENSION' && !d.portfolioId) {
    res.status(400).json({ error: 'Portfolio is required for an expiry extension request.' });
    return;
  }
  const targetAgencyId = roleKey === 'AGENCY' ? actor.agencyId : d.agencyId || actor.agencyId;
  const agency = targetAgencyId ? mockDb.agencies.find((a) => a.id === targetAgencyId) : undefined;
  const portfolio = d.portfolioId ? mockDb.portfolios.find((p) => p.id === d.portfolioId) : undefined;
  const now = new Date().toISOString();
  const reqObj = {
    id: `dreq-${Date.now()}`,
    requestType: d.requestType,
    requestedBy: actor.sub,
    requesterName: actor.name,
    requesterRole: actor.role as typeof mockDb.users[number]['role'],
    agencyId: targetAgencyId,
    agencyName: agency?.agencyName || 'Platform / Admin',
    portfolioId: d.portfolioId || null,
    portfolioName: portfolio?.name || 'All Portfolios',
    dateFrom: effDateFrom,
    dateTo: effDateTo,
    requestedExpiryDate: d.requestedExpiryDate || null,
    reason: d.reason.trim(),
    status: 'PENDING' as const,
    createdAt: now,
  };
  mockDb.dataRequests.unshift(reqObj);
  mockDb.notifications.unshift({
    id: `notif-${Date.now()}`,
    agencyId: null,
    title: d.requestType === 'EXPIRY_EXTENSION' ? 'New Portfolio Expiry Extension Request' : 'New Older Data Request',
    message:
      d.requestType === 'EXPIRY_EXTENSION'
        ? `${actor.name} (${reqObj.agencyName}) requested expiry extension for ${reqObj.portfolioName}${d.requestedExpiryDate ? ` until ${formatDdmmyyyy(d.requestedExpiryDate)}` : ''}`
        : `${actor.name} (${reqObj.agencyName}) requested ${formatDdmmyyyy(effDateFrom)} → ${formatDdmmyyyy(effDateTo)}`,
    severity: 'info',
    read: false,
    createdAt: now,
  });
  recordAllocationAudit({
    actor,
    action: 'data_request_created',
    entity: 'data_request',
    entityId: reqObj.id,
    afterJson: reqObj,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.status(201).json({ request: reqObj });
});

router.patch('/data-requests/:id/decision', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const reqObj = mockDb.dataRequests.find((r) => r.id === req.params.id);
  if (!reqObj) {
    res.status(404).json({ error: 'Data request not found' });
    return;
  }
  const schema = z.object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    decisionNote: z.string().optional(),
    accessMode: z.enum(['VIEW_ONLY', 'VIEW_EXPORT']).default('VIEW_ONLY'),
    expiryDays: z.number().int().min(1).max(90).default(15),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    requestedExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision payload' });
    return;
  }
  const d = parsed.data;
  if (d.decision === 'REJECTED' && (!d.decisionNote || !d.decisionNote.trim())) {
    res.status(400).json({ error: 'A rejection note is required.' });
    return;
  }
  const now = new Date();
  reqObj.status = d.decision;
  reqObj.decidedBy = actor.sub;
  reqObj.decidedAt = now.toISOString();
  reqObj.decisionNote = d.decisionNote?.trim() || null;

  let grant = null;
  let updatedPortfolio = null;
  if (d.decision === 'APPROVED') {
    if (reqObj.requestType === 'EXPIRY_EXTENSION' && reqObj.portfolioId) {
      const pf = mockDb.portfolios.find((p) => p.id === reqObj.portfolioId && !p.deletedAt);
      if (pf) {
        const fallbackDate = new Date(now.getTime() + d.expiryDays * 86400_000).toISOString().slice(0, 10);
        const newExpiry = d.requestedExpiryDate || reqObj.requestedExpiryDate || fallbackDate;
        const prevExpiry = pf.expiryDate || null;
        pf.expiryDate = newExpiry;
        pf.expiryExtendedCount = (pf.expiryExtendedCount || 0) + 1;
        if (pf.status === 'EXPIRED') {
          pf.status = 'Active';
        }
        pf.updatedAt = now.toISOString();
        updatedPortfolio = pf;
        mockDb.portfolioExpiryHistory.unshift({
          id: `pexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          portfolioId: pf.id,
          oldExpiryDate: prevExpiry,
          newExpiryDate: newExpiry,
          changedBy: actor.sub,
          role: actor.role as typeof mockDb.users[number]['role'],
          reason: d.decisionNote?.trim() || `Approved extension request (${reqObj.reason})`,
          createdAt: now.toISOString(),
        });
        recordAllocationAudit({
          actor,
          action: 'portfolio_expiry_extended',
          entity: 'portfolio',
          entityId: pf.id,
          beforeJson: { expiryDate: prevExpiry },
          afterJson: { expiryDate: newExpiry, status: pf.status },
          ip: getClientIp(req),
        });
      }
    } else {
      const expiresAt = new Date(now.getTime() + d.expiryDays * 86400_000).toISOString();
      grant = {
        id: `grant-${Date.now()}`,
        requestId: reqObj.id,
        grantedToAgencyId: reqObj.agencyId,
        grantedToUserId: reqObj.agencyId ? null : reqObj.requestedBy,
        portfolioId: reqObj.portfolioId,
        dateFrom: d.dateFrom || reqObj.dateFrom,
        dateTo: d.dateTo || reqObj.dateTo,
        accessMode: d.accessMode,
        expiresAt,
        createdBy: actor.sub,
        createdAt: now.toISOString(),
        revokedAt: null,
      };
      mockDb.dataGrants.unshift(grant);
    }
  }

  mockDb.notifications.unshift({
    id: `notif-${Date.now()}`,
    agencyId: reqObj.agencyId,
    title:
      reqObj.requestType === 'EXPIRY_EXTENSION'
        ? `Portfolio Expiry Extension ${d.decision}`
        : `Data Request ${d.decision}`,
    message:
      d.decision === 'APPROVED'
        ? reqObj.requestType === 'EXPIRY_EXTENSION' && updatedPortfolio
          ? `Portfolio "${updatedPortfolio.name}" extended until ${formatDdmmyyyy(updatedPortfolio.expiryDate || '')}. Employee & write access restored.`
          : `Archived data (${formatDdmmyyyy(grant!.dateFrom)} → ${formatDdmmyyyy(grant!.dateTo)}) is now available in Allocations.`
        : `Your request was rejected: ${reqObj.decisionNote}`,
    severity: d.decision === 'APPROVED' ? 'success' : 'warning',
    read: false,
    createdAt: now.toISOString(),
  });

  recordAllocationAudit({
    actor,
    action: `data_request_${d.decision.toLowerCase()}`,
    entity: 'data_request',
    entityId: reqObj.id,
    afterJson: { decision: d.decision, grantId: grant?.id || null },
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ request: reqObj, grant });
});

// 12. Data Grants (GET / POST / PATCH revoke)
router.get('/data-grants', authenticate, (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  const grants = roleKey === 'SUPER_ADMIN' ? mockDb.dataGrants : getActiveGrantsForActor(actor);
  res.json({ grants });
});

router.post('/data-grants', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const schema = z.object({
    grantedToAgencyId: z.string().nullable().optional(),
    grantedToUserId: z.string().nullable().optional(),
    portfolioId: z.string().nullable().optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    accessMode: z.enum(['VIEW_ONLY', 'VIEW_EXPORT']).default('VIEW_ONLY'),
    expiryDays: z.number().int().min(1).max(180).default(15),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.grantedToAgencyId && !parsed.data.grantedToUserId)) {
    res.status(400).json({ error: 'Target agency or user and valid date range are required.' });
    return;
  }
  const d = parsed.data;
  const now = new Date();
  const grant = {
    id: `grant-${Date.now()}`,
    requestId: null,
    grantedToAgencyId: d.grantedToAgencyId || null,
    grantedToUserId: d.grantedToUserId || null,
    portfolioId: d.portfolioId || null,
    dateFrom: d.dateFrom,
    dateTo: d.dateTo,
    accessMode: d.accessMode,
    expiresAt: new Date(now.getTime() + d.expiryDays * 86400_000).toISOString(),
    createdBy: actor.sub,
    createdAt: now.toISOString(),
    revokedAt: null,
  };
  mockDb.dataGrants.unshift(grant);
  mockDb.notifications.unshift({
    id: `notif-${Date.now()}`,
    agencyId: d.grantedToAgencyId || null,
    title: 'Archived Data Shared With You',
    message: `Super Admin shared archived allocations (${formatDdmmyyyy(d.dateFrom)} → ${formatDdmmyyyy(d.dateTo)}).`,
    severity: 'success',
    read: false,
    createdAt: now.toISOString(),
  });
  recordAllocationAudit({
    actor,
    action: 'data_grant_created',
    entity: 'data_grant',
    entityId: grant.id,
    afterJson: grant,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.status(201).json({ grant });
});

router.patch('/data-grants/:id/revoke', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const grant = mockDb.dataGrants.find((g) => g.id === req.params.id);
  if (!grant) {
    res.status(404).json({ error: 'Grant not found' });
    return;
  }
  grant.revokedAt = new Date().toISOString();
  if (grant.requestId) {
    const reqObj = mockDb.dataRequests.find((r) => r.id === grant.requestId);
    if (reqObj) reqObj.status = 'REVOKED';
  }
  recordAllocationAudit({
    actor,
    action: 'data_grant_revoked',
    entity: 'data_grant',
    entityId: grant.id,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ ok: true, grant });
});

// 13. Permission Matrix & Audit Logs (Super Admin)
router.get('/allocation-permissions', authenticate, (_req, res) => {
  res.json({ permissions: mockDb.allocationPermissions });
});

router.put('/allocation-permissions', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const before = { ...mockDb.allocationPermissions };
  const schema = z.object({
    maxMonthsAgency: z.number().int().min(1).max(24).optional(),
    maxExpiryDays: z.number().int().min(1).max(365).optional(),
    maskSensitiveForEmployee: z.boolean().optional(),
    maskSensitiveForAgency: z.boolean().optional(),
    employeeExportEnabled: z.boolean().optional(),
    adminEditDeleteEnabled: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid permission settings' });
    return;
  }
  mockDb.allocationPermissions = {
    ...mockDb.allocationPermissions,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.sub,
  };
  recordAllocationAudit({
    actor,
    action: 'allocation_permissions_updated',
    entity: 'allocation_permissions',
    entityId: 'global',
    beforeJson: before as unknown as Record<string, unknown>,
    afterJson: { ...mockDb.allocationPermissions } as unknown as Record<string, unknown>,
    ip: getClientIp(req),
  });
  saveDatabase();
  res.json({ permissions: mockDb.allocationPermissions });
});

router.get('/audit-logs', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 100);
  res.json({ logs: mockDb.auditLogs.slice(0, limit) });
});

// 14. Non-destructive demo seed for 4 roles + 2 agencies + 8 months allocations
router.post('/allocations/seed-demo', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const now = new Date();
  const nowIso = now.toISOString();
  const pwHash = bcrypt.hashSync('Demo@12345', 10);

  const ensureAgency = (id: string, name: string, email: string) => {
    if (!mockDb.agencies.some((a) => a.id === id)) {
      mockDb.agencies.push({
        id,
        agencyName: name,
        contactEmail: email,
        contactPhone: '+919800000001',
        maxSeats: 25,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  };
  ensureAgency('ag-alpha', 'Alpha Recovery Services', 'alpha@solvance.demo');
  ensureAgency('ag-beta', 'Beta Recovery Partners', 'beta@solvance.demo');

  const ensureUser = (id: string, email: string, name: string, role: typeof mockDb.users[number]['role'], agencyId: string | null) => {
    if (!mockDb.users.some((u) => u.email.toLowerCase() === email)) {
      mockDb.users.push({
        id,
        agencyId,
        name,
        email,
        passwordHash: pwHash,
        role,
        status: 'Available',
        team: agencyId ? 'Collections' : 'Platform HQ',
        avatarInitials: name.slice(0, 2).toUpperCase(),
        active: true,
        lastLogin: nowIso,
        hasCompletedOnboarding: true,
        canUploadAndDelete: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  };
  ensureUser('usr-admin-1', 'admin@solvance.demo', 'Company Admin', 'Admin', null);
  ensureUser('usr-ag-alpha', 'agency.alpha@solvance.demo', 'Alpha Agency Admin', 'Agency Admin', 'ag-alpha');
  ensureUser('usr-emp-alpha', 'employee.alpha@solvance.demo', 'Alpha Employee', 'Employee', 'ag-alpha');
  ensureUser('usr-ag-beta', 'agency.beta@solvance.demo', 'Beta Agency Admin', 'Agency Admin', 'ag-beta');

  const ensurePortfolio = (
    id: string,
    agencyId: string,
    name: string,
    expiryOffsetDays: number,
    status: 'Active' | 'EXPIRED',
  ) => {
    if (!mockDb.portfolios.some((p) => p.id === id)) {
      const expDate = new Date(now.getTime() + expiryOffsetDays * 86400_000).toISOString().slice(0, 10);
      mockDb.portfolios.push({
        id,
        agencyId,
        name,
        code: id.toUpperCase(),
        clientName: 'Solvance Demo Bank',
        productType: 'Personal Loan',
        bucket: '0-30',
        minOverdueAmount: 0,
        maxOverdueAmount: 1000000,
        minLoanAmount: 0,
        maxLoanAmount: 5000000,
        allocationFrom: nowIso.slice(0, 10),
        allocationTo: expDate,
        status,
        expiryDate: expDate,
        originalExpiryDate: expDate,
        expiryExtendedCount: 0,
        createdBy: actor.sub,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  };
  ensurePortfolio('pf-demo-active', 'ag-alpha', 'Demo Active Portfolio', 30, 'Active');
  ensurePortfolio('pf-demo-expiring', 'ag-alpha', 'Demo Expiring Soon', 3, 'Active');
  ensurePortfolio('pf-demo-expired', 'ag-alpha', 'Demo Expired Portfolio', -5, 'EXPIRED');

  let added = 0;
  for (let mOffset = 0; mOffset < 8; mOffset += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - mOffset, 10));
    const dateStr = d.toISOString().slice(0, 10);
    for (const ag of ['ag-alpha', 'ag-beta']) {
      const accNo = `DEMO-${ag === 'ag-alpha' ? 'A' : 'B'}-M${mOffset}`;
      if (!mockDb.accounts.some((a) => a.accountNumber === accNo)) {
        const pfId =
          ag === 'ag-alpha'
            ? mOffset === 0
              ? 'pf-demo-active'
              : mOffset === 1
                ? 'pf-demo-expiring'
                : 'pf-demo-expired'
            : undefined;
        mockDb.accounts.push({
          id: `acc-demo-${ag}-${mOffset}`,
          agencyId: ag,
          portfolioId: pfId,
          accountNumber: accNo,
          customerName: `${ag === 'ag-alpha' ? 'Alpha' : 'Beta'} Borrower M-${mOffset}`,
          crNumber: `CR-${mOffset}00`,
          phone: `+9198111000${mOffset}1`,
          altPhone: '',
          email: '',
          address: 'MG Road',
          city: mOffset % 2 === 0 ? 'Mumbai' : 'Bengaluru',
          state: mOffset % 2 === 0 ? 'Maharashtra' : 'Karnataka',
          source: 'Demo Seed',
          campaign: 'Retail PL Q4',
          group: 'Standard',
          bucket: mOffset < 2 ? '0-30' : mOffset < 5 ? '31-60' : '90+',
          tcl: 'Standard',
          fosId: '',
          fosName: '',
          agentId: ag === 'ag-alpha' ? 'usr-emp-alpha' : '',
          agentName: ag === 'ag-alpha' ? 'Alpha Employee' : '',
          principalAmount: 150000 + mOffset * 10000,
          overdueAmount: 22000 + mOffset * 2500,
          ptpAmount: 0,
          dpd: 15 + mOffset * 15,
          disposition: 'NC',
          dpCode: 'NC',
          vintage: '0-3M',
          allocationDate: dateStr,
          allocationFrom: dateStr,
          allocationTo: dateStr,
          lastContactedAt: '',
          nextFollowUpAt: '',
          createdAt: nowIso,
          status: 'Active',
        });
        added += 1;
      }
    }
  }

  recordAllocationAudit({
    actor,
    action: 'allocations_demo_seeded',
    entity: 'allocation',
    entityId: 'demo-seed',
    ip: getClientIp(req),
    detailsJson: { addedAccounts: added },
  });
  saveDatabase();
  res.json({ ok: true, addedAccounts: added });
});

// 15. Recycle Bin & Restore + Full Backup Export (Super Admin)
router.get('/admin/recycle-bin', authenticate, requireRole('Super Admin'), (_req, res) => {
  const agencies = mockDb.agencies
    .filter((a) => Boolean(a.deletedAt))
    .map((a) => ({
      entity: 'agency',
      id: a.id,
      label: a.agencyName,
      deletedAt: a.deletedAt,
      deletedBy: a.deletedBy,
      reason: a.deletionReason || '',
    }));
  const allocations = mockDb.accounts
    .filter((a) => Boolean(a.deletedAt))
    .map((a) => ({
      entity: 'allocation',
      id: a.id,
      label: `${a.accountNumber} — ${a.customerName}`,
      deletedAt: a.deletedAt,
      deletedBy: a.deletedBy,
      reason: a.deletionReason || '',
    }));
  res.json({ items: [...agencies, ...allocations] });
});

router.post('/admin/recycle-bin/:entity/:id/restore', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const { entity, id } = req.params;
  if (entity === 'agency') {
    const ag = mockDb.agencies.find((a) => a.id === id && a.deletedAt);
    if (!ag) {
      res.status(404).json({ error: 'Deleted agency not found' });
      return;
    }
    ag.deletedAt = null;
    ag.deletedBy = null;
    ag.deletionReason = null;
    ag.status = 'active';
    ag.updatedAt = new Date().toISOString();
    recordAllocationAudit({
      actor,
      action: 'agency_restored',
      entity: 'agency',
      entityId: ag.id,
      ip: getClientIp(req),
    });
    saveDatabase();
    res.json({ ok: true });
    return;
  }
  if (entity === 'allocation') {
    const acc = mockDb.accounts.find((a) => a.id === id && a.deletedAt);
    if (!acc) {
      res.status(404).json({ error: 'Deleted allocation not found' });
      return;
    }
    acc.deletedAt = null;
    acc.deletedBy = null;
    acc.deletionReason = null;
    acc.updatedAt = new Date().toISOString();
    recordAllocationAudit({
      actor,
      action: 'allocation_restored',
      entity: 'allocation',
      entityId: acc.id,
      ip: getClientIp(req),
    });
    saveDatabase();
    res.json({ ok: true });
    return;
  }
  res.status(400).json({ error: 'Unsupported entity type' });
});

router.get('/admin/export-backup', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const actor = toActor(req);
  const snap = snapshotDatabase();
  // Redact passwordHashes from user export for safety while preserving structure
  const safeSnap = {
    ...snap,
    exportedAt: new Date().toISOString(),
    exportedBy: actor.email,
    preserved: {
      ...snap.preserved,
      users: snap.preserved.users.map(({ passwordHash: _pw, ...u }) => u),
    },
  };
  recordAllocationAudit({
    actor,
    action: 'full_backup_exported',
    entity: 'database',
    entityId: 'primary',
    ip: getClientIp(req),
  });
  saveDatabase();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="solvance-backup-${new Date().toISOString().slice(0, 10)}.json"`,
  );
  res.send(JSON.stringify(safeSnap, null, 2));
});

export default router;
