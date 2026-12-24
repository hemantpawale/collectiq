import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import {
  authenticate,
  AuthedRequest,
  canUserUploadOrDelete,
  getScopedAgencyId,
  requireRole,
  sanitizeString,
} from '../middleware/auth.ts';
import { filterAccounts } from './dashboard.ts';
import { DispositionCode, Role } from '../types.ts';
import { applyDataVisibilityToAccount, getEffectiveCallingPermissions, recordAuditLog } from '../utils/dataVisibility.ts';
import { isAccountAssignedToEmployee, resolveCanonicalRole } from '../services/rbacPolicy.ts';

const router = Router();

function findAccount(idOrNumber: unknown) {
  const clean = sanitizeString(idOrNumber);
  return mockDb.accounts.find((a) => !a.deletedAt && (a.id === clean || a.accountNumber === clean));
}

function getAssignableAgentsForAgency(agencyId?: string | null) {
  const users = mockDb.users.filter(
    (u) =>
      u.active &&
      u.role !== 'Super Admin' &&
      (!agencyId || u.agencyId === agencyId),
  );
  if (users.length > 0) {
    return users.map((u) => ({ id: u.id, name: u.name, team: u.team }));
  }
  return mockDb.agents
    .filter((a) => !agencyId || (a.agencyId || 'ag-1') === agencyId)
    .map((a) => ({ id: a.id, name: a.name, team: a.team }));
}

function getAssignableFosForAgency(agencyId?: string | null) {
  const fosUsers = mockDb.users.filter(
    (u) => u.active && u.role === 'FOS' && (!agencyId || u.agencyId === agencyId),
  );
  if (fosUsers.length > 0) {
    return fosUsers.map((u) => ({ id: u.id, name: u.name, zone: u.team }));
  }
  return mockDb.fos.map((f) => ({ id: f.id, name: f.name, zone: f.zone }));
}

function buildAccountDetail(account: (typeof mockDb.accounts)[number], role?: Role) {
  const visibleAccount = applyDataVisibilityToAccount(account, role);
  const agencyAgents = getAssignableAgentsForAgency(account.agencyId);
  const agencyFos = getAssignableFosForAgency(account.agencyId);
  // Synchronize agentId / fosId with authoritative user IDs when legacy agp- or name-only matches exist
  if (visibleAccount.agentId && !agencyAgents.some((a) => a.id === visibleAccount.agentId)) {
    const matched = agencyAgents.find(
      (a) =>
        `agp-${a.id}` === visibleAccount.agentId ||
        (visibleAccount.agentName && a.name === visibleAccount.agentName),
    );
    if (matched) {
      visibleAccount.agentId = matched.id;
      visibleAccount.agentName = matched.name;
    }
  } else if (!visibleAccount.agentId && visibleAccount.agentName && visibleAccount.agentName !== 'Unassigned') {
    const matched = agencyAgents.find((a) => a.name === visibleAccount.agentName);
    if (matched) visibleAccount.agentId = matched.id;
  }

  return {
    account: visibleAccount,
    callingPermissions: getEffectiveCallingPermissions(role),
    history: mockDb.history.filter((h) => h.accountNumber === account.accountNumber),
    payments: mockDb.payments.filter((p) => p.accountNumber === account.accountNumber),
    notes: mockDb.notes.filter((n) => n.accountId === account.id),
    callLogs: mockDb.callLogs.filter((c) => c.accountId === account.id),
    ptpHistory: mockDb.ptpHistory.filter((p) => p.accountId === account.id),
    allocationHistory: mockDb.allocations.filter((al) => al.accountId === account.id),
    documents: mockDb.documents.filter((d) => d.accountId === account.id),
    agents: agencyAgents,
    fos: agencyFos,
  };
}

function canCallerAccessAccount(req: AuthedRequest, account: (typeof mockDb.accounts)[number]): boolean {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  if (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId) return false;
  if (resolveCanonicalRole(req.user?.role) === 'EMPLOYEE') {
    return isAccountAssignedToEmployee(account, req.user?.sub || '', req.user?.name || '');
  }
  return true;
}

router.get('/', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const isEmployee = resolveCanonicalRole(req.user?.role) === 'EMPLOYEE';
  const callerScope = isEmployee && req.user ? { userId: req.user.sub, userName: req.user.name || '' } : null;
  const filtered = filterAccounts(req.query as Record<string, unknown>, userAgencyId, callerScope);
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
    agents: getAssignableAgentsForAgency(userAgencyId),
    fos: getAssignableFosForAgency(userAgencyId),
  });
});

router.get('/:id', authenticate, (req: AuthedRequest, res) => {
  const account = findAccount(req.params.id);
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  if (!canCallerAccessAccount(req, account)) {
    res.status(403).json({ error: 'Account is not allocated to your user account' });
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

router.patch('/:id/assign', authenticate, requireRole('Super Admin', 'Agency Admin', 'Admin', 'Manager'), (req: AuthedRequest, res) => {
  const schema = z.object({
    agentId: z.string().optional(),
    fosId: z.string().optional(),
    reason: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  const account = findAccount(req.params.id);
  if (!account || !parsed.success) {
    res.status(400).json({ error: 'Invalid assignment payload' });
    return;
  }
  const userAgencyId = getScopedAgencyId(req);
  if (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId) {
    res.status(403).json({ error: 'Cross-agency assignment denied' });
    return;
  }
  const actor = req.user?.name || 'System';
  const now = new Date().toISOString();
  const prevAgentName = account.agentName || 'Unassigned';
  const prevFosName = account.fosName || 'Unassigned';

  if (parsed.data.agentId !== undefined) {
    if (parsed.data.agentId === '') {
      account.agentId = '';
      account.agentName = 'Unassigned';
    } else {
      const agencyAgents = getAssignableAgentsForAgency(account.agencyId);
      const ag =
        agencyAgents.find((a) => a.id === parsed.data.agentId || `agp-${a.id}` === parsed.data.agentId) ||
        mockDb.agents.find((a) => a.id === parsed.data.agentId);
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
  }
  if (parsed.data.fosId !== undefined) {
    if (parsed.data.fosId === '') {
      account.fosId = '';
      account.fosName = 'Unassigned';
    } else {
      const agencyFos = getAssignableFosForAgency(account.agencyId);
      const fos =
        agencyFos.find((f) => f.id === parsed.data.fosId) ||
        mockDb.fos.find((f) => f.id === parsed.data.fosId);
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
  }
  mockDb.history.unshift({
    id: `his-${Date.now()}`,
    agencyId: account.agencyId || 'ag-1',
    accountNumber: account.accountNumber,
    customerName: account.customerName,
    actor,
    actorRole: req.user?.role || 'Manager',
    type: 'Allocation',
    summary: `Reassigned Agent (${prevAgentName} → ${account.agentName}) / FOS (${prevFosName} → ${account.fosName})${parsed.data.reason ? ` — ${sanitizeString(parsed.data.reason)}` : ''}`,
    timestamp: now,
  });
  recordAuditLog({
    userId: req.user?.sub || 'system',
    userName: actor,
    action: 'account_reassigned',
    entity: 'account',
    entityId: account.id,
    detailsJson: {
      previousAgent: prevAgentName,
      newAgent: account.agentName,
      previousFos: prevFosName,
      newFos: account.fosName,
      reason: parsed.data.reason || '',
    },
  });
  saveDatabase();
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

    const userAgencyId = getScopedAgencyId(req);
    let updated = 0;
    const nowIso = new Date().toISOString();
    const actor = req.user?.name || 'Admin';
    for (const acc of mockDb.accounts) {
      if (userAgencyId && (acc.agencyId || 'ag-1') !== userAgencyId) continue;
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

// Update account fields (Agency Admin or permitted Employee within same agency)
router.patch('/:id', authenticate, (req: AuthedRequest, res) => {
  const account = findAccount(req.params.id);
  const userAgencyId = getScopedAgencyId(req);
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const patchSchema = z.object({
    customerName: z.string().min(2).max(120).optional(),
    phone: z.string().min(8).max(20).optional(),
    altPhone: z.string().max(20).optional(),
    email: z.string().max(120).optional(),
    address: z.string().max(240).optional(),
    city: z.string().max(80).optional(),
    bucket: z.string().max(40).optional(),
    overdueAmount: z.number().nonnegative().optional(),
    principalAmount: z.number().nonnegative().optional(),
  });
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid account update payload' });
    return;
  }

  if (parsed.data.customerName !== undefined) account.customerName = sanitizeString(parsed.data.customerName);
  if (parsed.data.phone !== undefined) account.phone = sanitizeString(parsed.data.phone);
  if (parsed.data.altPhone !== undefined) account.altPhone = sanitizeString(parsed.data.altPhone);
  if (parsed.data.email !== undefined) account.email = sanitizeString(parsed.data.email);
  if (parsed.data.address !== undefined) account.address = sanitizeString(parsed.data.address);
  if (parsed.data.city !== undefined) account.city = sanitizeString(parsed.data.city);
  if (parsed.data.bucket !== undefined) account.bucket = sanitizeString(parsed.data.bucket);
  if (parsed.data.overdueAmount !== undefined) account.overdueAmount = parsed.data.overdueAmount;
  if (parsed.data.principalAmount !== undefined) account.principalAmount = parsed.data.principalAmount;

  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: account.agencyId || userAgencyId || 'ag-1',
    type: 'Note',
    accountNumber: account.accountNumber,
    actor: req.user?.name || 'Agent',
    summary: `Account details updated by ${req.user?.name || 'User'}`,
    timestamp: new Date().toISOString(),
  });
  recordAuditLog({
    userId: req.user?.sub || '',
    userName: req.user?.name || 'User',
    action: 'account_updated',
    entity: 'account',
    entityId: account.id,
    detailsJson: { accountNumber: account.accountNumber },
  });
  saveDatabase();
  res.json(buildAccountDetail(account, req.user?.role));
});

// Delete account (Agency Admin or permitted Employee within same agency)
router.delete('/:id', authenticate, (req: AuthedRequest, res) => {
  const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!canUserUploadOrDelete(actorUser)) {
    res.status(403).json({ error: 'You do not have permission to delete accounts.' });
    return;
  }
  const account = findAccount(req.params.id);
  const userAgencyId = getScopedAgencyId(req);
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  mockDb.accounts = mockDb.accounts.filter((a) => a.id !== account.id);
  mockDb.notes = mockDb.notes.filter((n) => n.accountId !== account.id);
  mockDb.documents = mockDb.documents.filter((d) => d.accountId !== account.id);
  mockDb.ptpHistory = mockDb.ptpHistory.filter((p) => p.accountId !== account.id);
  mockDb.allocations = mockDb.allocations.filter((al) => al.accountId !== account.id);

  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: account.agencyId || userAgencyId || 'ag-1',
    type: 'Note',
    accountNumber: account.accountNumber,
    actor: req.user?.name || 'User',
    summary: `Account ${account.accountNumber} deleted`,
    timestamp: new Date().toISOString(),
  });
  recordAuditLog({
    userId: req.user?.sub || '',
    userName: req.user?.name || 'User',
    action: 'account_deleted',
    entity: 'account',
    entityId: account.id,
    detailsJson: { accountNumber: account.accountNumber },
  });
  saveDatabase();
  res.json({ deleted: true, accountId: account.id });
});

// Upload document/file to an account (Agency Admin or permitted Employee within same agency)
router.post('/:id/documents', authenticate, (req: AuthedRequest, res) => {
  const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!canUserUploadOrDelete(actorUser)) {
    res.status(403).json({ error: 'You do not have permission to upload documents.' });
    return;
  }
  const account = findAccount(req.params.id);
  const userAgencyId = getScopedAgencyId(req);
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const docSchema = z.object({
    name: z.string().min(1).max(160),
    type: z.string().min(1).max(60).default('Document'),
    sizeLabel: z.string().max(40).default('1 KB'),
    url: z.string().max(2_500_000).optional(),
  });
  const parsed = docSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid document payload' });
    return;
  }

  const doc = {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    accountId: account.id,
    name: sanitizeString(parsed.data.name),
    type: sanitizeString(parsed.data.type),
    size: sanitizeString(parsed.data.sizeLabel),
    uploadedAt: new Date().toISOString(),
  };
  mockDb.documents.unshift(doc);
  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: account.agencyId || userAgencyId || 'ag-1',
    type: 'Note',
    accountNumber: account.accountNumber,
    actor: req.user?.name || 'Agent',
    summary: `Uploaded file "${doc.name}"`,
    timestamp: doc.uploadedAt,
  });
  saveDatabase();
  res.status(201).json({ document: doc, ...buildAccountDetail(account, req.user?.role) });
});

// Delete document/file from an account (Agency Admin or permitted Employee within same agency)
router.delete('/:id/documents/:docId', authenticate, (req: AuthedRequest, res) => {
  const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
  if (!canUserUploadOrDelete(actorUser)) {
    res.status(403).json({ error: 'You do not have permission to remove documents.' });
    return;
  }
  const account = findAccount(req.params.id);
  const userAgencyId = getScopedAgencyId(req);
  if (!account || (userAgencyId && (account.agencyId || 'ag-1') !== userAgencyId)) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const doc = mockDb.documents.find(
    (d) => d.id === req.params.docId && d.accountId === account.id,
  );
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  mockDb.documents = mockDb.documents.filter((d) => d.id !== doc.id);
  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: account.agencyId || userAgencyId || 'ag-1',
    type: 'Note',
    accountNumber: account.accountNumber,
    actor: req.user?.name || 'Agent',
    summary: `Removed file "${doc.name}"`,
    timestamp: new Date().toISOString(),
  });
  saveDatabase();
  res.json({ deleted: true, ...buildAccountDetail(account, req.user?.role) });
});

export default router;
