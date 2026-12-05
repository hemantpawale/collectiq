import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireRole, sanitizeString } from '../middleware/auth.ts';
import { filterAccounts } from './dashboard.ts';
import { DispositionCode, Role } from '../types.ts';
import { applyDataVisibilityToAccount, isPortfolioArchived } from '../utils/dataVisibility.ts';

const router = Router();

function findAccount(idOrNumber: unknown) {
  const clean = sanitizeString(idOrNumber);
  return mockDb.accounts.find((a) => a.id === clean || a.accountNumber === clean);
}

function buildAccountDetail(account: (typeof mockDb.accounts)[number], role?: Role) {
  return {
    account: applyDataVisibilityToAccount(account, role),
    history: mockDb.history.filter((h) => h.accountNumber === account.accountNumber),
    payments: mockDb.payments.filter((p) => p.accountNumber === account.accountNumber),
    notes: mockDb.notes.filter((n) => n.accountId === account.id),
    callLogs: mockDb.callLogs.filter((c) => c.accountId === account.id),
    ptpHistory: mockDb.ptpHistory.filter((p) => p.accountId === account.id),
    allocationHistory: mockDb.allocations.filter((al) => al.accountId === account.id),
    documents: mockDb.documents.filter((d) => d.accountId === account.id),
    agents: mockDb.agents.map((a) => ({ id: a.id, name: a.name, team: a.team })),
    fos: mockDb.fos.map((f) => ({ id: f.id, name: f.name, zone: f.zone })),
  };
}

router.get('/', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const isAgentRole =
    req.user?.role === 'Agent' || req.user?.role === 'Employee' || req.user?.role === 'FOS';
  const filtered = filterAccounts(req.query as Record<string, unknown>).filter((a) => {
    if (isPortfolioArchived(a.portfolioId)) return false;
    if (userAgencyId && (a.agencyId || 'ag-1') !== userAgencyId) return false;
    if (isAgentRole && a.agentId && a.agentId !== req.user?.sub) return false;
    return true;
  });
  const visible = filtered.map((a) => applyDataVisibilityToAccount(a, req.user?.role));
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(500, Math.max(5, Number(req.query.pageSize) || 20));
  const total = visible.length;
  const start = (page - 1) * pageSize;
  const items = visible.slice(start, start + pageSize);

  res.json({
    items,
    allFiltered: visible,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    agents: mockDb.agents.map((a) => ({ id: a.id, name: a.name, team: a.team })),
    fos: mockDb.fos.map((f) => ({ id: f.id, name: f.name, zone: f.zone })),
  });
});

router.get('/:id', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const account = findAccount(req.params.id);
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  res.json(buildAccountDetail(account, req.user?.role));
});

router.post('/:id/notes', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ content: z.string().min(2).max(500) });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid note or account' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  mockDb.notes.unshift({
    id: `note-${Date.now()}`,
    accountId: account.id,
    author: actor,
    content: sanitizeString(parsed.data.content),
    createdAt: now,
  });
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Agent',
    type: 'Note',
    summary: `Note added: ${sanitizeString(parsed.data.content)}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.post('/:id/ptp', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    date: z.string().min(8),
    amount: z.number().positive(),
    mode: z.string().min(2),
  });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid PTP payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  account.disposition = 'PTP';
  account.dpCode = 'PTP-1';
  account.ptpAmount = parsed.data.amount;
  account.lastContactedAt = now;
  account.nextFollowUpAt = new Date(parsed.data.date).toISOString();

  mockDb.ptpHistory.unshift({
    id: `ptp-${Date.now()}`,
    accountId: account.id,
    type: 'PTP',
    amount: parsed.data.amount,
    promisedDate: parsed.data.date,
    mode: sanitizeString(parsed.data.mode),
    status: 'Open',
    createdBy: actor,
    createdAt: now,
  });
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Agent',
    type: 'PTP',
    summary: `PTP set for ₹${parsed.data.amount.toLocaleString('en-IN')} via ${parsed.data.mode} due ${parsed.data.date}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.post('/:id/callback', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ date: z.string().min(8), notes: z.string().default('Callback scheduled') });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid callback payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  account.disposition = 'CBK';
  account.dpCode = 'CBK-1';
  account.lastContactedAt = now;
  account.nextFollowUpAt = new Date(parsed.data.date).toISOString();

  mockDb.ptpHistory.unshift({
    id: `cbk-${Date.now()}`,
    accountId: account.id,
    type: 'CBK',
    amount: 0,
    promisedDate: parsed.data.date,
    mode: 'Phone',
    status: 'Open',
    createdBy: actor,
    createdAt: now,
  });
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Agent',
    type: 'Call',
    summary: `Callback scheduled for ${parsed.data.date} — ${sanitizeString(parsed.data.notes)}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.post('/:id/call-log', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    disposition: z.enum(['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP']),
    durationSec: z.number().min(5).max(7200).default(120),
    notes: z.string().min(2),
  });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid call log payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  account.disposition = parsed.data.disposition as DispositionCode;
  account.dpCode = `${parsed.data.disposition}-1`;
  account.lastContactedAt = now;

  mockDb.callLogs.unshift({
    id: `call-${Date.now()}`,
    accountId: account.id,
    agentName: actor,
    disposition: parsed.data.disposition as DispositionCode,
    durationSec: parsed.data.durationSec,
    notes: sanitizeString(parsed.data.notes),
    calledAt: now,
  });
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Agent',
    type: 'Call',
    summary: `Call logged (${parsed.data.disposition}, ${parsed.data.durationSec}s): ${sanitizeString(parsed.data.notes)}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.post('/:id/payment', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    amount: z.number().positive(),
    mode: z.enum(['UPI', 'NEFT', 'Card', 'Cash', 'Cheque']),
  });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid payment payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  account.overdueAmount = Math.max(0, account.overdueAmount - parsed.data.amount);
  account.lastContactedAt = now;
  if (account.overdueAmount === 0) {
    account.disposition = 'PAID';
    account.status = 'Settled';
  }

  const receiptNo = `RCPT-${Math.floor(60000 + Math.random() * 39999)}`;
  mockDb.payments.unshift({
    id: `pay-${Date.now()}`,
    receiptNo,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    amount: parsed.data.amount,
    mode: parsed.data.mode,
    status: 'Cleared',
    collectedBy: actor,
    paidAt: now,
    campaign: account.campaign,
  });
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Agent',
    type: 'Payment',
    summary: `Payment ₹${parsed.data.amount.toLocaleString('en-IN')} (${parsed.data.mode}) recorded — ${receiptNo}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.patch('/:id/assign', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ agentId: z.string().optional(), fosId: z.string().optional() });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid assignment payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();

  if (parsed.data.agentId) {
    const ag = mockDb.agents.find((a) => a.id === parsed.data.agentId);
    if (ag) {
      account.agentId = ag.id;
      account.agentName = ag.name;
      mockDb.allocations.unshift({
        id: `alloc-${Date.now()}`,
        accountId: account.id,
        assignedTo: ag.name,
        role: 'Agent',
        assignedBy: actor,
        assignedAt: now,
      });
    }
  }
  if (parsed.data.fosId) {
    const fos = mockDb.fos.find((f) => f.id === parsed.data.fosId);
    if (fos) {
      account.fosId = fos.id;
      account.fosName = fos.name;
      mockDb.allocations.unshift({
        id: `alloc-${Date.now()}-f`,
        accountId: account.id,
        assignedTo: fos.name,
        role: 'FOS',
        assignedBy: actor,
        assignedAt: now,
      });
    }
  }
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Manager',
    type: 'Allocation',
    summary: `Reassigned to Agent ${account.agentName} / FOS ${account.fosName}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

router.patch('/:id/status', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({ status: z.enum(['Active', 'Settled', 'Escalated', 'Legal']) });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid status payload' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  account.status = parsed.data.status;
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Manager',
    type: 'Escalation',
    summary: `Account status changed to ${parsed.data.status}`,
    timestamp: now,
  });
  res.json(buildAccountDetail(account, req.user?.role));
});

const bulkAssignSchema = z.object({
  accountIds: z.array(z.string()).min(1),
  agentId: z.string().optional(),
  fosId: z.string().optional(),
  allocationFrom: z.string().min(8),
  allocationTo: z.string().min(8),
});

router.post(
  '/bulk-assign',
  authenticate,
  requireRole('Admin', 'Manager'),
  (req: AuthedRequest, res) => {
    const parsed = bulkAssignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulk assign payload (Date Limit is required)' });
      return;
    }
    if (parsed.data.allocationTo < parsed.data.allocationFrom) {
      res.status(400).json({ error: 'Allocation To Date must be on or after From Date' });
      return;
    }

    const agent = parsed.data.agentId
      ? mockDb.agents.find((a) => a.id === parsed.data.agentId)
      : undefined;
    const fos = parsed.data.fosId
      ? mockDb.fos.find((f) => f.id === parsed.data.fosId)
      : undefined;

    let updated = 0;
    const nowIso = new Date().toISOString();
    const actor = req.user?.name || 'Admin';
    for (const acc of mockDb.accounts) {
      if (parsed.data.accountIds.includes(acc.id)) {
        if (agent) {
          acc.agentId = agent.id;
          acc.agentName = agent.name;
          mockDb.allocations.unshift({
            id: `al-${Date.now()}-${updated}-a`,
            accountId: acc.id,
            assignedTo: agent.name,
            role: 'Agent',
            assignedBy: actor,
            assignedAt: nowIso,
          });
        }
        if (fos) {
          acc.fosId = fos.id;
          acc.fosName = fos.name;
          mockDb.allocations.unshift({
            id: `al-${Date.now()}-${updated}-f`,
            accountId: acc.id,
            assignedTo: fos.name,
            role: 'FOS',
            assignedBy: actor,
            assignedAt: nowIso,
          });
        }
        acc.allocationFrom = parsed.data.allocationFrom;
        acc.allocationTo = parsed.data.allocationTo;
        updated += 1;
      }
    }

    saveDatabase();
    res.json({
      updated,
      message: `Updated ${updated} account(s) (Date Limit: ${parsed.data.allocationFrom} to ${parsed.data.allocationTo})`,
    });
  },
);

export default router;
