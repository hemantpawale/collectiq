import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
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
import { Account, PortfolioConfig } from '../types.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function enrichPortfolio(p: PortfolioConfig) {
  const matching = mockDb.accounts.filter(
    (a) => a.portfolioId === p.id || a.campaign === p.code || a.campaign === p.name,
  );
  return {
    ...p,
    accountCount: matching.length,
    totalOverdue: matching.reduce((sum, a) => sum + a.overdueAmount, 0),
  };
}

export function createPortfolioRouter(io: SocketIOServer): Router {
  const router = Router();

  router.get('/', authenticate, (req: AuthedRequest, res) => {
    const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
    const visiblePortfolios = !userAgencyId
      ? mockDb.portfolios
      : mockDb.portfolios.filter((p) => (p.agencyId || 'ag-1') === userAgencyId);
    res.json({
      portfolios: visiblePortfolios.map(enrichPortfolio),
      agents: mockDb.agents.map((a) => ({ id: a.id, name: a.name, team: a.team, status: a.status })),
      fos: mockDb.fos.map((f) => ({ id: f.id, name: f.name, zone: f.zone })),
    });
  });

  const createSchema = z.object({
    name: z.string().min(2).max(80),
    code: z.string().min(2).max(40),
    productType: z.string().min(2).max(40),
    bucket: z.string().min(2).max(30),
    minOverdueAmount: z.number().min(0),
    maxOverdueAmount: z.number().positive(),
    minLoanAmount: z.number().min(0),
    maxLoanAmount: z.number().positive(),
    allocationFrom: z.string().min(8),
    allocationTo: z.string().min(8),
  });

  router.post('/', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to create portfolios.' });
      return;
    }
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid portfolio details', details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    if (d.maxOverdueAmount < d.minOverdueAmount || d.maxLoanAmount < d.minLoanAmount) {
      res.status(400).json({ error: 'Value Set max amount must be >= min amount' });
      return;
    }
    if (d.allocationTo < d.allocationFrom) {
      res.status(400).json({ error: 'Allocation To Date must be on or after From Date' });
      return;
    }

    const now = new Date().toISOString().slice(0, 10);
    const portfolio: PortfolioConfig = {
      id: `pf-${Date.now()}`,
      agencyId: req.user?.agencyId ?? 'ag-1',
      name: sanitizeString(d.name),
      code: sanitizeString(d.code),
      productType: sanitizeString(d.productType),
      bucket: sanitizeString(d.bucket),
      minOverdueAmount: d.minOverdueAmount,
      maxOverdueAmount: d.maxOverdueAmount,
      minLoanAmount: d.minLoanAmount,
      maxLoanAmount: d.maxLoanAmount,
      allocationFrom: d.allocationFrom,
      allocationTo: d.allocationTo,
      status: 'Active',
      createdBy: req.user?.name || 'Admin',
      createdAt: now,
      updatedAt: now,
    };

    mockDb.portfolios.unshift(portfolio);
    mockDb.history.unshift({
      id: `his-${Date.now()}`,
      accountNumber: portfolio.code,
      customerName: portfolio.name,
      actor: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'Admin',
      type: 'Allocation',
      summary: `Created portfolio ${portfolio.name} (${portfolio.code}) with Value Set ₹${portfolio.minOverdueAmount.toLocaleString('en-IN')}–₹${portfolio.maxOverdueAmount.toLocaleString('en-IN')}`,
      timestamp: new Date().toISOString(),
    });
    saveDatabase();
    io.emit('dashboard:update', { reason: 'portfolio_created', portfolioId: portfolio.id });
    res.status(201).json({ portfolio: enrichPortfolio(portfolio) });
  });

  router.patch('/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to modify portfolios.' });
      return;
    }
    const userAgencyId = getScopedAgencyId(req);
    const portfolio = mockDb.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio || (userAgencyId && (portfolio.agencyId || 'ag-1') !== userAgencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const patchSchema = z.object({
      name: z.string().min(2).max(80).optional(),
      bucket: z.string().min(2).max(30).optional(),
      minOverdueAmount: z.number().min(0).optional(),
      maxOverdueAmount: z.number().positive().optional(),
      minLoanAmount: z.number().min(0).optional(),
      maxLoanAmount: z.number().positive().optional(),
      allocationFrom: z.string().min(8).optional(),
      allocationTo: z.string().min(8).optional(),
      status: z.enum(['Active', 'Paused']).optional(),
    });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload' });
      return;
    }
    const next = { ...portfolio, ...parsed.data, updatedAt: new Date().toISOString().slice(0, 10) };
    if (next.maxOverdueAmount < next.minOverdueAmount || next.maxLoanAmount < next.minLoanAmount) {
      res.status(400).json({ error: 'Value Set max amount must be >= min amount' });
      return;
    }
    if (next.allocationTo < next.allocationFrom) {
      res.status(400).json({ error: 'Allocation To Date must be on or after From Date' });
      return;
    }
    Object.assign(portfolio, next);
    saveDatabase();
    res.json({ portfolio: enrichPortfolio(portfolio) });
  });

  const excelRowSchema = z.object({
    accountNumber: z.string().min(2),
    customerName: z.string().min(2),
    phone: z.string().min(8),
    city: z.string().optional(),
    loanAmount: z.number().nonnegative().optional(),
    overdueAmount: z.number().nonnegative(),
    dpd: z.number().int().nonnegative().optional(),
    bucket: z.string().optional(),
    group: z.string().optional(),
    source: z.string().optional(),
    email: z.string().optional(),
    address: z.string().optional(),
  });

  router.post('/:id/import-excel', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to upload files.' });
      return;
    }
    const userAgencyId = getScopedAgencyId(req);
    const portfolio = mockDb.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio || (userAgencyId && (portfolio.agencyId || 'ag-1') !== userAgencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const bodySchema = z.object({
      rows: z.array(excelRowSchema).min(1).max(2000),
      filterByValueSet: z.boolean().optional(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Excel rows payload', details: parsed.error.flatten() });
      return;
    }

    let imported = 0;
    let updated = 0;
    let skippedValueSet = 0;
    const nowIso = new Date().toISOString();

    for (const row of parsed.data.rows) {
      const loanAmt = row.loanAmount ?? Math.round(row.overdueAmount * 4);
      if (
        parsed.data.filterByValueSet &&
        (row.overdueAmount < portfolio.minOverdueAmount ||
          row.overdueAmount > portfolio.maxOverdueAmount ||
          loanAmt < portfolio.minLoanAmount ||
          loanAmt > portfolio.maxLoanAmount)
      ) {
        skippedValueSet += 1;
        continue;
      }

      const accNum = sanitizeString(row.accountNumber);
      const targetAgencyId = portfolio.agencyId || userAgencyId || 'ag-1';
      const existing = mockDb.accounts.find(
        (a) => a.accountNumber === accNum && (a.agencyId || 'ag-1') === targetAgencyId,
      );
      if (existing) {
        existing.customerName = sanitizeString(row.customerName);
        existing.phone = sanitizeString(row.phone);
        existing.overdueAmount = row.overdueAmount;
        existing.principalAmount = loanAmt;
        existing.dpd = row.dpd ?? existing.dpd;
        existing.bucket = sanitizeString(row.bucket || portfolio.bucket);
        existing.campaign = portfolio.code;
        existing.portfolioId = portfolio.id;
        existing.allocationFrom = portfolio.allocationFrom;
        existing.allocationTo = portfolio.allocationTo;
        updated += 1;
      } else {
        const dpd = row.dpd ?? 45;
        const newAcc: Account = {
          id: `acc-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
          agencyId: targetAgencyId,
          accountNumber: accNum,
          customerName: sanitizeString(row.customerName),
          crNumber: `CR-${Math.floor(100000 + Math.random() * 899999)}`,
          phone: sanitizeString(row.phone),
          altPhone: '',
          email: sanitizeString(row.email || ''),
          address: sanitizeString(row.address || ''),
          city: sanitizeString(row.city || 'Mumbai'),
          source: sanitizeString(row.source || 'Excel Upload'),
          campaign: portfolio.code,
          group: sanitizeString(row.group || 'North-A'),
          bucket: sanitizeString(row.bucket || portfolio.bucket),
          tcl: 'TCL-Standard',
          fosId: '',
          fosName: 'Unassigned',
          agentId: '',
          agentName: 'Unassigned',
          principalAmount: loanAmt,
          overdueAmount: row.overdueAmount,
          ptpAmount: 0,
          dpd,
          disposition: 'NC',
          dpCode: 'NC',
          vintage: dpd <= 90 ? '0-3M' : dpd <= 180 ? '3-6M' : '6-12M',
          lastContactedAt: nowIso,
          nextFollowUpAt: portfolio.allocationTo,
          portfolioId: portfolio.id,
          allocationFrom: portfolio.allocationFrom,
          allocationTo: portfolio.allocationTo,
          status: 'Active',
        };
        mockDb.accounts.unshift(newAcc);
        imported += 1;
      }
    }

    mockDb.history.unshift({
      id: `his-${Date.now()}`,
      accountNumber: portfolio.code,
      customerName: portfolio.name,
      actor: req.user?.name || 'Admin',
      actorRole: req.user?.role || 'Admin',
      type: 'Allocation',
      summary: `Excel upload into ${portfolio.name}: ${imported} imported, ${updated} updated${skippedValueSet ? `, ${skippedValueSet} skipped (outside Value Set)` : ''}`,
      timestamp: nowIso,
    });
    saveDatabase();
    io.emit('dashboard:update', { reason: 'excel_import', portfolioId: portfolio.id });
    res.json({
      imported,
      updated,
      skippedValueSet,
      portfolio: enrichPortfolio(portfolio),
    });
  });

  router.post('/:id/random-allocate', authenticate, requireRole('Admin', 'Manager'), (req: AuthedRequest, res) => {
    const userAgencyId = getScopedAgencyId(req);
    const portfolio = mockDb.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio || (userAgencyId && (portfolio.agencyId || 'ag-1') !== userAgencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }

    const schema = z.object({
      agentIds: z.array(z.string()).default([]),
      fosIds: z.array(z.string()).default([]),
      allocationFrom: z.string().min(8),
      allocationTo: z.string().min(8),
      respectValueSet: z.boolean().default(true),
      onlyUnassigned: z.boolean().default(false),
      limit: z.number().int().positive().max(2000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid random allocation payload' });
      return;
    }
    const { agentIds, fosIds, allocationFrom, allocationTo, respectValueSet, onlyUnassigned, limit } = parsed.data;
    if (allocationTo < allocationFrom) {
      res.status(400).json({ error: 'Allocation To Date must be on or after From Date' });
      return;
    }
    if (!agentIds.length && !fosIds.length) {
      res.status(400).json({ error: 'Select at least one Agent or FOS for random allocation' });
      return;
    }

    const selectedAgents = mockDb.agents.filter((a) => agentIds.includes(a.id));
    const selectedFos = mockDb.fos.filter((f) => fosIds.includes(f.id));
    if (!selectedAgents.length && !selectedFos.length) {
      res.status(400).json({ error: 'No valid Agents or FOS found for selection' });
      return;
    }

    let candidates = mockDb.accounts.filter(
      (a) =>
        (!userAgencyId || (a.agencyId || 'ag-1') === userAgencyId) &&
        (a.portfolioId === portfolio.id || a.campaign === portfolio.code || a.campaign === portfolio.name),
    );
    if (respectValueSet) {
      candidates = candidates.filter(
        (a) =>
          a.overdueAmount >= portfolio.minOverdueAmount &&
          a.overdueAmount <= portfolio.maxOverdueAmount &&
          a.principalAmount >= portfolio.minLoanAmount &&
          a.principalAmount <= portfolio.maxLoanAmount,
      );
    }
    if (onlyUnassigned) {
      candidates = candidates.filter((a) => !a.agentId || a.agentName === 'Unassigned');
    }

    const shuffled = shuffleArray(candidates);
    const targetList = limit ? shuffled.slice(0, limit) : shuffled;
    const actor = req.user?.name || 'Admin';
    const nowIso = new Date().toISOString();
    const distribution: Record<string, number> = {};

    targetList.forEach((acc, idx) => {
      acc.allocationFrom = allocationFrom;
      acc.allocationTo = allocationTo;
      acc.portfolioId = portfolio.id;

      if (selectedAgents.length) {
        const ag = selectedAgents[idx % selectedAgents.length];
        acc.agentId = ag.id;
        acc.agentName = ag.name;
        distribution[ag.name] = (distribution[ag.name] || 0) + 1;
        mockDb.allocations.unshift({
          id: `al-${Date.now()}-${idx}-a`,
          accountId: acc.id,
          assignedTo: ag.name,
          role: 'Agent',
          assignedBy: actor,
          assignedAt: nowIso,
        });
      }
      if (selectedFos.length) {
        const fos = selectedFos[idx % selectedFos.length];
        acc.fosId = fos.id;
        acc.fosName = fos.name;
        distribution[`FOS: ${fos.name}`] = (distribution[`FOS: ${fos.name}`] || 0) + 1;
        mockDb.allocations.unshift({
          id: `al-${Date.now()}-${idx}-f`,
          accountId: acc.id,
          assignedTo: fos.name,
          role: 'FOS',
          assignedBy: actor,
          assignedAt: nowIso,
        });
      }
    });

    mockDb.history.unshift({
      id: `his-${Date.now()}`,
      accountNumber: portfolio.code,
      customerName: portfolio.name,
      actor,
      actorRole: req.user?.role || 'Admin',
      type: 'Allocation',
      summary: `Randomly allocated ${targetList.length} accounts in ${portfolio.name} (Date Limit: ${allocationFrom} to ${allocationTo})`,
      timestamp: nowIso,
    });
    saveDatabase();
    io.emit('dashboard:update', { reason: 'random_allocation', portfolioId: portfolio.id, count: targetList.length });

    res.json({
      allocatedCount: targetList.length,
      allocationFrom,
      allocationTo,
      distribution,
      message: `Randomly allocated ${targetList.length} accounts (${allocationFrom} to ${allocationTo}).`,
    });
  });

  router.delete('/:id', authenticate, (req: AuthedRequest, res) => {
    const actorUser = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!canUserUploadOrDelete(actorUser)) {
      res.status(403).json({ error: 'You do not have permission to delete portfolios.' });
      return;
    }
    const userAgencyId = getScopedAgencyId(req);
    const portfolio = mockDb.portfolios.find((p) => p.id === req.params.id);
    if (!portfolio || (userAgencyId && (portfolio.agencyId || 'ag-1') !== userAgencyId)) {
      res.status(404).json({ error: 'Portfolio not found' });
      return;
    }
    const deleteAccounts = req.query.deleteAccounts === '1' || req.query.deleteAccounts === 'true';
    mockDb.portfolios = mockDb.portfolios.filter((p) => p.id !== portfolio.id);
    let removedAccounts = 0;
    if (deleteAccounts) {
      const before = mockDb.accounts.length;
      mockDb.accounts = mockDb.accounts.filter(
        (a) =>
          !(
            (!userAgencyId || (a.agencyId || 'ag-1') === userAgencyId) &&
            (a.portfolioId === portfolio.id || a.campaign === portfolio.code)
          ),
      );
      removedAccounts = before - mockDb.accounts.length;
    }
    mockDb.history.unshift({
      id: `his-${Date.now()}`,
      agencyId: portfolio.agencyId || userAgencyId || 'ag-1',
      accountNumber: portfolio.code,
      customerName: portfolio.name,
      actor: req.user?.name || 'User',
      actorRole: req.user?.role || 'Agent',
      type: 'Allocation',
      summary: `Deleted portfolio ${portfolio.name}${removedAccounts ? ` (${removedAccounts} accounts removed)` : ''}`,
      timestamp: new Date().toISOString(),
    });
    saveDatabase();
    io.emit('dashboard:update', { reason: 'portfolio_deleted', portfolioId: portfolio.id });
    res.json({ deleted: true, portfolioId: portfolio.id, removedAccounts });
  });

  return router;
}
