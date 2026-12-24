import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireActiveSubscription, sanitizeString } from '../middleware/auth.ts';
import {
  getActorContext,
  getAgencyTimezone,
  isAccountAssignedToEmployee,
  maskMobileValue,
  toDateInTimezone,
} from '../services/rbacPolicy.ts';
import { applyDataVisibilityToAccount } from '../utils/dataVisibility.ts';
import {
  Account,
  CallbackReminder,
  FollowUpTask,
  FollowUpTaskType,
  PaymentBatch,
  PaymentRecord,
} from '../types.ts';

function toPaise(amount: number): number {
  return Math.round(amount * 100);
}

function fromPaise(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

function splitCustomerName(fullName: string): { first: string; last: string } {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: 'Unknown', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

function resolvePortfolioCategory(account: Account): 'Flow' | 'Vintage' {
  if (account.dpd >= 90 || (account.vintage && account.vintage !== '0-3M')) {
    return 'Vintage';
  }
  return 'Flow';
}

export function recomputeAccountCollectionState(account: Account): void {
  const confirmedPayments = mockDb.payments.filter(
    (p) =>
      p.accountNumber === account.accountNumber &&
      (p.agencyId || 'ag-1') === (account.agencyId || 'ag-1') &&
      p.status === 'Cleared',
  );
  const confirmedPaise = confirmedPayments.reduce((s, p) => s + toPaise(p.amount), 0);
  const basePrincipalPaise = toPaise(account.principalAmount || account.outstanding || account.overdueAmount || 0);
  const remainingPaise = Math.max(0, basePrincipalPaise - confirmedPaise);
  if (basePrincipalPaise > 0) {
    account.overdueAmount = fromPaise(remainingPaise);
  }
  if (confirmedPaise > 0 && remainingPaise === 0) {
    account.disposition = 'PAID';
    account.status = 'Settled';
  } else if (account.status === 'Settled' && remainingPaise > 0) {
    account.status = 'Active';
    if (account.disposition === 'PAID') account.disposition = 'PTP';
  }

  // Re-evaluate PTP / BPTP tasks for this account
  const todayStr = toDateInTimezone(new Date(), getAgencyTimezone(account.agencyId));
  const ptpTasks = mockDb.followUpTasks.filter(
    (t) =>
      t.accountNumber === account.accountNumber &&
      t.agencyId === (account.agencyId || 'ag-1') &&
      (t.taskType === 'PTP' || t.taskType === 'BPTP'),
  );
  for (const task of ptpTasks) {
    task.receivedAmount = fromPaise(confirmedPaise);
    const promisedPaise = toPaise(task.promisedAmount || 0);
    if (promisedPaise > 0 && confirmedPaise >= promisedPaise) {
      task.status = 'Completed';
      task.taskType = 'PTP';
    } else if (task.dueDate < todayStr && confirmedPaise < promisedPaise) {
      task.status = 'Broken';
      task.taskType = 'BPTP';
    } else {
      task.status = 'Open';
      task.taskType = 'PTP';
    }
    task.updatedAt = new Date().toISOString();
  }
}

export function createTasksAndPaymentsRouter(): Router {
  const router = Router();

  // ── TASKS: FOLLOW-UP LISTS (CBK / PTP / BPTP / TRACE / REFUSAL) ───────────
  router.get('/tasks/followups', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const taskType = sanitizeString(req.query.type).toUpperCase() as FollowUpTaskType | '';
    const fromDate = sanitizeString(req.query.from);
    const toDate = sanitizeString(req.query.to);
    const staffId = actor.canonicalRole === 'EMPLOYEE' ? actor.userId : sanitizeString(req.query.staffId);
    const campaign = sanitizeString(req.query.campaign);
    const portfolioId = sanitizeString(req.query.portfolioId);
    const dpCode = sanitizeString(req.query.dpCode).toUpperCase();
    const search = sanitizeString(req.query.search).toLowerCase();

    const filtered = mockDb.followUpTasks.filter((t) => {
      if (actor.agencyId && t.agencyId !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && t.assignedToId !== actor.userId) return false;
      if (taskType && t.taskType !== taskType) return false;
      if (fromDate && t.dueDate < fromDate) return false;
      if (toDate && t.dueDate > toDate) return false;
      if (staffId && t.assignedToId !== staffId) return false;
      if (campaign && t.campaign !== campaign) return false;
      if (portfolioId && t.portfolioId !== portfolioId) return false;
      if (dpCode && t.dpCode.toUpperCase() !== dpCode) return false;
      if (search) {
        const hay = `${t.id} ${t.accountNumber} ${t.customerFirstName} ${t.customerLastName} ${t.customerMobile} ${t.portfolioName} ${t.assignedToName} ${t.remarks}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    // Deduplicate accounts when computing Flow / Vintage Accounts & POS
    const seenFlow = new Set<string>();
    const seenVintage = new Set<string>();
    let flowPos = 0;
    let vintagePos = 0;
    for (const t of filtered) {
      const acc = mockDb.accounts.find((a) => a.id === t.accountId || a.accountNumber === t.accountNumber);
      const pos = acc?.overdueAmount ?? acc?.principalAmount ?? 0;
      if (t.portfolioCategory === 'Flow') {
        if (!seenFlow.has(t.accountNumber)) {
          seenFlow.add(t.accountNumber);
          flowPos += pos;
        }
      } else {
        if (!seenVintage.has(t.accountNumber)) {
          seenVintage.add(t.accountNumber);
          vintagePos += pos;
        }
      }
    }

    const sanitizedTasks = filtered.map((t) => {
      const acc = mockDb.accounts.find((a) => a.id === t.accountId || a.accountNumber === t.accountNumber);
      if (!acc || actor.canonicalRole === 'SUPER_ADMIN') return t;
      const masked = applyDataVisibilityToAccount(acc, actor.role);
      return {
        ...t,
        customerMobile: masked.phone || maskMobileValue(t.customerMobile, 'mask'),
      };
    });

    res.json({
      tasks: sanitizedTasks,
      summary: {
        totalTasks: filtered.length,
        flowAccounts: seenFlow.size,
        flowPos: Number(flowPos.toFixed(2)),
        vintageAccounts: seenVintage.size,
        vintagePos: Number(vintagePos.toFixed(2)),
      },
      canMutate: actor.canonicalRole === 'EMPLOYEE',
    });
  });

  const createFollowUpSchema = z.object({
    taskType: z.enum(['CBK', 'PTP', 'BPTP', 'TRACE', 'REFUSAL']),
    accountId: z.string().min(1),
    dpCodeId: z.string().nullable().optional(),
    dpCode: z.string().min(1),
    dueDate: z.string().min(8),
    dueTime: z.string().default('10:00'),
    promisedAmount: z.number().nonnegative().nullable().optional(),
    remarks: z.string().trim().min(1, 'Remarks are required'),
    traceReason: z.string().nullable().optional(),
    refusalReason: z.string().nullable().optional(),
    nextAction: z.string().nullable().optional(),
    idempotencyKey: z.string().max(120).optional(),
  });

  router.post('/tasks/followups', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    if (actor.canonicalRole === 'AGENCY_ADMIN') {
      res.status(403).json({
        error: 'Agency Admins have read-only access to employee follow-up tasks and cannot submit feedback as an employee.',
        code: 'ADMIN_TASK_MUTATION_DENIED',
      });
      return;
    }

    const parsed = createFollowUpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid follow-up task payload', details: parsed.error.flatten() });
      return;
    }

    if (parsed.data.idempotencyKey) {
      const existing = mockDb.followUpTasks.find((t) => t.idempotencyKey === parsed.data.idempotencyKey);
      if (existing) {
        res.status(200).json({ task: existing, deduplicated: true });
        return;
      }
    }

    const account = mockDb.accounts.find(
      (a) => a.id === parsed.data.accountId || a.accountNumber === parsed.data.accountId,
    );
    if (!account) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    if (actor.agencyId && (account.agencyId || 'ag-1') !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency account access denied' });
      return;
    }
    if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(account, actor.userId, actor.userName)) {
      res.status(403).json({ error: 'You can only submit tasks/feedback for accounts assigned to you.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const { first, last } = splitCustomerName(account.customerName);
    const portfolio = mockDb.portfolios.find((p) => p.id === account.portfolioId);

    const task: FollowUpTask = {
      id: `ftk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      agencyId: account.agencyId || actor.agencyId || 'ag-1',
      taskType: parsed.data.taskType,
      accountId: account.id,
      accountNumber: account.accountNumber,
      customerFirstName: first,
      customerLastName: last,
      customerMobile: account.phone,
      portfolioId: account.portfolioId || null,
      portfolioName: portfolio?.name || account.campaign || 'Default Portfolio',
      portfolioCategory: resolvePortfolioCategory(account),
      campaign: account.campaign || '',
      group: account.group || '',
      dpCodeId: parsed.data.dpCodeId || null,
      dpCode: sanitizeString(parsed.data.dpCode).toUpperCase(),
      dueDate: parsed.data.dueDate.slice(0, 10),
      dueTime: parsed.data.dueTime || '10:00',
      promisedAmount: parsed.data.promisedAmount ?? null,
      receivedAmount: 0,
      status: parsed.data.taskType === 'BPTP' ? 'Broken' : 'Open',
      remarks: sanitizeString(parsed.data.remarks),
      traceReason: parsed.data.traceReason ? sanitizeString(parsed.data.traceReason) : null,
      refusalReason: parsed.data.refusalReason ? sanitizeString(parsed.data.refusalReason) : null,
      nextAction: parsed.data.nextAction ? sanitizeString(parsed.data.nextAction) : null,
      assignedToId: account.agentId || actor.userId,
      assignedToName: account.agentName || actor.userName,
      createdById: actor.userId,
      createdByName: actor.userName,
      idempotencyKey: parsed.data.idempotencyKey || null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    mockDb.followUpTasks.unshift(task);
    account.lastContactedAt = nowIso;
    account.nextFollowUpAt = `${task.dueDate}T${task.dueTime}:00.000Z`;
    account.dpCode = task.dpCode;
    if (['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'].includes(task.taskType)) {
      account.disposition = task.taskType as typeof account.disposition;
    }
    if (task.taskType === 'PTP' && task.promisedAmount) {
      account.ptpAmount = task.promisedAmount;
      mockDb.ptpHistory.unshift({
        id: `ptp-${Date.now()}`,
        accountId: account.id,
        type: 'PTP',
        amount: task.promisedAmount,
        promisedDate: task.dueDate,
        mode: 'Phone',
        status: 'Open',
        createdBy: actor.userName,
        createdAt: nowIso,
      });
    }
    if (task.taskType === 'CBK') {
      mockDb.ptpHistory.unshift({
        id: `cbk-${Date.now()}`,
        accountId: account.id,
        type: 'CBK',
        amount: 0,
        promisedDate: task.dueDate,
        mode: 'Phone',
        status: 'Open',
        createdBy: actor.userName,
        createdAt: nowIso,
      });
      const agencyCfg = mockDb.agencySettings.find((s) => s.agencyId === task.agencyId);
      const advanceMin = agencyCfg?.callbackAdvanceReminderMinutes ?? 15;
      const dueAtMs = Date.parse(`${task.dueDate}T${task.dueTime}:00+05:30`);
      const remindAtMs = Number.isFinite(dueAtMs) ? dueAtMs - advanceMin * 60_000 : Date.now();
      const reminder: CallbackReminder = {
        id: `rem-${crypto.randomUUID()}`,
        agencyId: task.agencyId,
        employeeId: task.assignedToId,
        taskId: task.id,
        accountId: account.id,
        accountNumber: account.accountNumber,
        customerNameMasked: account.customerName,
        dueAt: Number.isFinite(dueAtMs) ? new Date(dueAtMs).toISOString() : nowIso,
        remindAt: new Date(remindAtMs).toISOString(),
        status: 'scheduled',
        readAt: null,
        snoozedUntil: null,
        completedAt: null,
        createdAt: nowIso,
      };
      mockDb.callbackReminders.unshift(reminder);
    }

    mockDb.history.unshift({
      id: `his-ftk-${Date.now()}`,
      agencyId: task.agencyId,
      accountNumber: account.accountNumber,
      customerName: account.customerName,
      actor: actor.userName,
      actorRole: actor.role,
      type: task.taskType === 'PTP' || task.taskType === 'BPTP' ? 'PTP' : 'Call',
      summary: `${task.taskType} (${task.dpCode}) scheduled for ${task.dueDate} ${task.dueTime}: ${task.remarks}`,
      timestamp: nowIso,
      metadata: { taskId: task.id, taskType: task.taskType },
    });

    saveDatabase();
    res.status(201).json({ task });
  });

  router.patch('/tasks/followups/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    if (actor.canonicalRole === 'AGENCY_ADMIN') {
      res.status(403).json({
        error: 'Agency Admins cannot modify or complete employee follow-up tasks.',
        code: 'ADMIN_TASK_MUTATION_DENIED',
      });
      return;
    }

    const task = mockDb.followUpTasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Follow-up task not found' });
      return;
    }
    if (actor.agencyId && task.agencyId !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency task access denied' });
      return;
    }
    if (actor.canonicalRole === 'EMPLOYEE' && task.assignedToId !== actor.userId) {
      res.status(403).json({ error: 'You can only update your own assigned tasks' });
      return;
    }

    const schema = z.object({
      status: z.enum(['Open', 'Completed', 'Rescheduled', 'Broken', 'Cancelled']).optional(),
      dueDate: z.string().optional(),
      dueTime: z.string().optional(),
      remarks: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid follow-up task update' });
      return;
    }

    const nowIso = new Date().toISOString();
    if (parsed.data.status) task.status = parsed.data.status;
    if (parsed.data.dueDate) task.dueDate = parsed.data.dueDate.slice(0, 10);
    if (parsed.data.dueTime) task.dueTime = parsed.data.dueTime;
    if (parsed.data.remarks !== undefined) task.remarks = sanitizeString(parsed.data.remarks);
    task.updatedAt = nowIso;

    // Cancel or reschedule linked callback reminders
    for (const rem of mockDb.callbackReminders) {
      if (rem.taskId === task.id) {
        if (task.status === 'Completed' || task.status === 'Cancelled') {
          rem.status = task.status === 'Completed' ? 'completed' : 'cancelled';
          rem.completedAt = nowIso;
        } else if (parsed.data.dueDate || parsed.data.dueTime) {
          const dueAtMs = Date.parse(`${task.dueDate}T${task.dueTime}:00+05:30`);
          if (Number.isFinite(dueAtMs)) {
            rem.dueAt = new Date(dueAtMs).toISOString();
            rem.remindAt = new Date(dueAtMs - 15 * 60_000).toISOString();
            rem.status = 'scheduled';
          }
        }
      }
    }

    mockDb.history.unshift({
      id: `his-ftku-${Date.now()}`,
      agencyId: task.agencyId,
      accountNumber: task.accountNumber,
      customerName: `${task.customerFirstName} ${task.customerLastName}`.trim(),
      actor: actor.userName,
      actorRole: actor.role,
      type: task.taskType === 'CBK' ? 'Call' : 'PTP',
      summary: `Updated ${task.taskType} task (${task.status}, due ${task.dueDate} ${task.dueTime}): ${task.remarks}`,
      timestamp: nowIso,
    });

    saveDatabase();
    res.json({ task });
  });

  // ── PAYMENTS: PAID ACCOUNTS, ELIGIBLE ACCOUNTS, EDIT, REVERSE, BATCHES ───
  router.get('/payments/paid-accounts', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const search = sanitizeString(req.query.search).toLowerCase();
    const fromDate = sanitizeString(req.query.from);
    const toDate = sanitizeString(req.query.to);

    const confirmed = mockDb.payments.filter((p) => {
      if (p.status !== 'Cleared') return false;
      if (actor.agencyId && (p.agencyId || 'ag-1') !== actor.agencyId) return false;
      const paidDay = (p.paidAt || '').slice(0, 10);
      if (fromDate && paidDay < fromDate) return false;
      if (toDate && paidDay > toDate) return false;
      const acc = mockDb.accounts.find((a) => a.accountNumber === p.accountNumber);
      if (actor.canonicalRole === 'EMPLOYEE') {
        if (!acc || !isAccountAssignedToEmployee(acc, actor.userId, actor.userName)) return false;
      }
      if (search) {
        const hay = `${p.receiptNo} ${p.accountNumber} ${p.customerName} ${p.collectedBy} ${p.transactionRef || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const items = confirmed.map((p) => {
      const acc = mockDb.accounts.find((a) => a.accountNumber === p.accountNumber);
      const balance = acc?.overdueAmount ?? 0;
      return {
        ...p,
        balance,
        paymentType: p.paymentType || (balance === 0 ? 'Full' : 'Partial'),
        canEditOrReverse:
          actor.canonicalRole === 'AGENCY_ADMIN' ||
          actor.canonicalRole === 'SUPER_ADMIN' ||
          (actor.canonicalRole === 'EMPLOYEE' &&
            (p.collectedById === actor.userId || p.collectedBy === actor.userName)),
      };
    });

    res.json({
      payments: items,
      totalConfirmedAmount: fromPaise(items.reduce((s, p) => s + toPaise(p.amount), 0)),
    });
  });

  router.get('/payments/eligible-accounts', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const search = sanitizeString(req.query.search).toLowerCase();
    const list = mockDb.accounts
      .filter((a) => {
        if (actor.agencyId && (a.agencyId || 'ag-1') !== actor.agencyId) return false;
        if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(a, actor.userId, actor.userName)) {
          return false;
        }
        if ((a.overdueAmount || 0) <= 0) return false;
        if (search) {
          return `${a.accountNumber} ${a.customerName}`.toLowerCase().includes(search);
        }
        return true;
      })
      .slice(0, 30)
      .map((a) => applyDataVisibilityToAccount(a, actor.role));
    res.json({ accounts: list });
  });

  const recordPaymentSchema = z.object({
    accountNumber: z.string().min(1),
    amount: z.number().positive(),
    mode: z.enum(['UPI', 'NEFT', 'Card', 'Cash', 'Cheque']),
    paidAt: z.string().optional(),
    transactionRef: z.string().max(100).optional(),
    receiptNo: z.string().max(100).optional(),
    remarks: z.string().max(500).optional(),
    proofUrl: z.string().max(400).nullable().optional(),
    idempotencyKey: z.string().max(120).optional(),
  });

  router.post('/payments/record', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const parsed = recordPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment payload', details: parsed.error.flatten() });
      return;
    }

    if (parsed.data.idempotencyKey) {
      const dup = mockDb.payments.find((p) => p.idempotencyKey === parsed.data.idempotencyKey);
      if (dup) {
        res.status(200).json({ payment: dup, deduplicated: true });
        return;
      }
    }

    const accNum = sanitizeString(parsed.data.accountNumber);
    const account = mockDb.accounts.find((a) => a.accountNumber === accNum || a.id === accNum);
    if (!account) {
      res.status(404).json({ error: 'Account not found in your agency' });
      return;
    }
    if (actor.agencyId && (account.agencyId || 'ag-1') !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency payment recording denied' });
      return;
    }
    if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(account, actor.userId, actor.userName)) {
      res.status(403).json({ error: 'Employees can only record payments on accounts currently assigned to them.' });
      return;
    }

    const amountPaise = toPaise(parsed.data.amount);
    const overduePaise = toPaise(account.overdueAmount || 0);
    if (amountPaise <= 0 || (overduePaise > 0 && amountPaise > overduePaise)) {
      res.status(400).json({
        error: `Payment amount ₹${parsed.data.amount} exceeds remaining overdue balance ₹${account.overdueAmount}.`,
      });
      return;
    }

    if (parsed.data.transactionRef) {
      const dupRef = mockDb.payments.find(
        (p) =>
          p.status === 'Cleared' &&
          p.transactionRef &&
          p.transactionRef === parsed.data.transactionRef &&
          (p.agencyId || 'ag-1') === (account.agencyId || 'ag-1'),
      );
      if (dupRef) {
        res.status(409).json({ error: `Duplicate transaction reference ${parsed.data.transactionRef}`, payment: dupRef });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const portfolio = mockDb.portfolios.find((pf) => pf.id === account.portfolioId);
    const receiptNo = sanitizeString(parsed.data.receiptNo || `RCPT-${Date.now().toString().slice(-6)}`);

    // Ensure baseline principalAmount exists before deducting so reversals restore exact balance
    if (!account.principalAmount || account.principalAmount < account.overdueAmount) {
      account.principalAmount = account.overdueAmount;
    }

    const receipt: PaymentRecord = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      agencyId: account.agencyId || actor.agencyId || 'ag-1',
      accountId: account.id,
      portfolioId: account.portfolioId || null,
      portfolioName: portfolio?.name || account.campaign || '',
      receiptNo,
      transactionRef: parsed.data.transactionRef ? sanitizeString(parsed.data.transactionRef) : undefined,
      accountNumber: account.accountNumber,
      customerName: account.customerName,
      amount: fromPaise(amountPaise),
      mode: parsed.data.mode,
      status: 'Cleared',
      paymentType: amountPaise >= overduePaise ? 'Full' : 'Partial',
      collectedById: actor.userId,
      collectedBy: actor.userName,
      paidAt: parsed.data.paidAt || nowIso.slice(0, 10),
      campaign: account.campaign || '',
      remarks: parsed.data.remarks ? sanitizeString(parsed.data.remarks) : '',
      proofUrl: parsed.data.proofUrl || null,
      idempotencyKey: parsed.data.idempotencyKey || null,
      updatedAt: nowIso,
      updatedBy: actor.userName,
    };

    mockDb.payments.unshift(receipt);
    recomputeAccountCollectionState(account);

    mockDb.history.unshift({
      id: `his-pay-${Date.now()}`,
      agencyId: receipt.agencyId,
      accountNumber: account.accountNumber,
      customerName: account.customerName,
      actor: actor.userName,
      actorRole: actor.role,
      type: 'Payment',
      summary: `Confirmed ${receipt.paymentType} ${receipt.mode} payment ₹${receipt.amount.toLocaleString('en-IN')} (${receipt.receiptNo}), remaining balance ₹${account.overdueAmount.toLocaleString('en-IN')}`,
      timestamp: nowIso,
      metadata: { paymentId: receipt.id, amount: receipt.amount },
    });

    saveDatabase();
    res.status(201).json({ payment: receipt, remainingBalance: account.overdueAmount });
  });

  router.patch('/payments/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const payment = mockDb.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    if (actor.agencyId && (payment.agencyId || 'ag-1') !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency payment edit denied' });
      return;
    }
    const account = mockDb.accounts.find((a) => a.accountNumber === payment.accountNumber);
    if (actor.canonicalRole === 'EMPLOYEE') {
      const isOwn = payment.collectedById === actor.userId || payment.collectedBy === actor.userName;
      if (!isOwn || !account || !isAccountAssignedToEmployee(account, actor.userId, actor.userName)) {
        res.status(403).json({ error: 'Employees can edit only their own payment entries on currently assigned accounts.' });
        return;
      }
    }
    if (payment.status === 'Reversed') {
      res.status(400).json({ error: 'Cannot edit a reversed payment.' });
      return;
    }

    const schema = z.object({
      amount: z.number().positive(),
      mode: z.enum(['UPI', 'NEFT', 'Card', 'Cash', 'Cheque']).optional(),
      reason: z.string().trim().min(3, 'Edit reason is required'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment edit payload', details: parsed.error.flatten() });
      return;
    }

    const nowIso = new Date().toISOString();
    const oldAmount = payment.amount;
    payment.amount = fromPaise(toPaise(parsed.data.amount));
    if (parsed.data.mode) payment.mode = parsed.data.mode;
    payment.remarks = `${payment.remarks ? `${payment.remarks} | ` : ''}Edited: ${sanitizeString(parsed.data.reason)}`;
    payment.updatedAt = nowIso;
    payment.updatedBy = actor.userName;

    if (account) {
      recomputeAccountCollectionState(account);
      payment.paymentType = account.overdueAmount === 0 ? 'Full' : 'Partial';
    }

    mockDb.paymentReversals.unshift({
      id: `rev-${Date.now()}`,
      agencyId: payment.agencyId || 'ag-1',
      paymentId: payment.id,
      accountNumber: payment.accountNumber,
      originalAmount: oldAmount,
      actorId: actor.userId,
      actorName: actor.userName,
      reason: sanitizeString(parsed.data.reason),
      resultingStatus: 'Corrected',
      createdAt: nowIso,
    });

    mockDb.history.unshift({
      id: `his-paye-${Date.now()}`,
      agencyId: payment.agencyId || 'ag-1',
      accountNumber: payment.accountNumber,
      customerName: payment.customerName,
      actor: actor.userName,
      actorRole: actor.role,
      type: 'Payment',
      summary: `Corrected payment ${payment.receiptNo} from ₹${oldAmount} to ₹${payment.amount}: ${sanitizeString(parsed.data.reason)}`,
      timestamp: nowIso,
    });

    saveDatabase();
    res.json({ payment, remainingBalance: account?.overdueAmount ?? 0 });
  });

  router.post('/payments/:id/reverse', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const payment = mockDb.payments.find((p) => p.id === req.params.id);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    if (actor.agencyId && (payment.agencyId || 'ag-1') !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency payment reversal denied' });
      return;
    }
    const account = mockDb.accounts.find((a) => a.accountNumber === payment.accountNumber);
    if (actor.canonicalRole === 'EMPLOYEE') {
      const isOwn = payment.collectedById === actor.userId || payment.collectedBy === actor.userName;
      if (!isOwn || !account || !isAccountAssignedToEmployee(account, actor.userId, actor.userName)) {
        res.status(403).json({ error: 'Employees can reverse only their own payment entries on currently assigned accounts.' });
        return;
      }
    }
    if (payment.status === 'Reversed') {
      res.status(409).json({ error: 'Payment is already reversed. Double reversal is blocked.' });
      return;
    }

    const schema = z.object({ reason: z.string().trim().min(3, 'Reversal reason is required') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reversal reason (min 3 chars) is required' });
      return;
    }

    const nowIso = new Date().toISOString();
    payment.status = 'Reversed';
    payment.reversedAt = nowIso;
    payment.reversedBy = actor.userName;
    payment.reversalReason = sanitizeString(parsed.data.reason);
    payment.updatedAt = nowIso;
    payment.updatedBy = actor.userName;

    if (account) {
      recomputeAccountCollectionState(account);
    }

    const reversal = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      agencyId: payment.agencyId || 'ag-1',
      paymentId: payment.id,
      accountNumber: payment.accountNumber,
      originalAmount: payment.amount,
      actorId: actor.userId,
      actorName: actor.userName,
      reason: sanitizeString(parsed.data.reason),
      resultingStatus: 'Reversed' as const,
      createdAt: nowIso,
    };
    mockDb.paymentReversals.unshift(reversal);

    mockDb.history.unshift({
      id: `his-rev-${Date.now()}`,
      agencyId: payment.agencyId || 'ag-1',
      accountNumber: payment.accountNumber,
      customerName: payment.customerName,
      actor: actor.userName,
      actorRole: actor.role,
      type: 'Payment',
      summary: `Reversed payment ${payment.receiptNo} (₹${payment.amount.toLocaleString('en-IN')}) — ${reversal.reason}. Note: No bank refund initiated.`,
      timestamp: nowIso,
    });

    saveDatabase();
    res.json({ payment, reversal, remainingBalance: account?.overdueAmount ?? 0 });
  });

  router.get('/payments/reversals', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const items = mockDb.paymentReversals.filter((r) => {
      if (actor.agencyId && r.agencyId !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE') {
        const acc = mockDb.accounts.find((a) => a.accountNumber === r.accountNumber);
        if (!acc || !isAccountAssignedToEmployee(acc, actor.userId, actor.userName)) return false;
      }
      return true;
    });
    res.json({ reversals: items });
  });

  router.get('/payments/batches', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const batches = mockDb.paymentBatches.filter((b) => {
      if (actor.agencyId && b.agencyId !== actor.agencyId) return false;
      if (actor.canonicalRole === 'EMPLOYEE' && b.uploadedById !== actor.userId) return false;
      return true;
    });
    res.json({ batches });
  });

  const batchImportSchema = z.object({
    fileName: z.string().min(1),
    dryRun: z.boolean().default(false),
    rows: z.array(
      z.object({
        accountNumber: z.string(),
        amount: z.number(),
        mode: z.enum(['UPI', 'NEFT', 'Card', 'Cash', 'Cheque']).default('UPI'),
        paidAt: z.string().optional(),
        transactionRef: z.string().optional(),
        remarks: z.string().optional(),
      }),
    ),
  });

  router.post('/payments/batches/import', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const parsed = batchImportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid batch import payload' });
      return;
    }

    const errors: Array<{ row: number; accountNumber?: string; message: string }> = [];
    const validRows: Array<{
      account: Account;
      amount: number;
      mode: 'UPI' | 'NEFT' | 'Card' | 'Cash' | 'Cheque';
      paidAt: string;
      transactionRef?: string;
      remarks?: string;
    }> = [];
    const seenRefs = new Set<string>();

    parsed.data.rows.forEach((r, idx) => {
      const rowNum = idx + 1;
      const acc = mockDb.accounts.find((a) => a.accountNumber === r.accountNumber.trim());
      if (!acc || (actor.agencyId && (acc.agencyId || 'ag-1') !== actor.agencyId)) {
        errors.push({ row: rowNum, accountNumber: r.accountNumber, message: 'Account not found in agency' });
        return;
      }
      if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(acc, actor.userId, actor.userName)) {
        errors.push({ row: rowNum, accountNumber: r.accountNumber, message: 'Account not assigned to employee' });
        return;
      }
      if (!Number.isFinite(r.amount) || r.amount <= 0) {
        errors.push({ row: rowNum, accountNumber: r.accountNumber, message: 'Amount must be positive' });
        return;
      }
      if (r.transactionRef) {
        const refKey = r.transactionRef.trim();
        if (seenRefs.has(refKey) || mockDb.payments.some((p) => p.status === 'Cleared' && p.transactionRef === refKey)) {
          errors.push({ row: rowNum, accountNumber: r.accountNumber, message: `Duplicate transactionRef ${refKey}` });
          return;
        }
        seenRefs.add(refKey);
      }
      validRows.push({
        account: acc,
        amount: fromPaise(toPaise(r.amount)),
        mode: r.mode,
        paidAt: r.paidAt || new Date().toISOString().slice(0, 10),
        transactionRef: r.transactionRef,
        remarks: r.remarks,
      });
    });

    if (parsed.data.dryRun) {
      res.json({
        dryRun: true,
        totalRows: parsed.data.rows.length,
        validCount: validRows.length,
        failedCount: errors.length,
        errors,
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const batchId = `pbat-${Date.now()}`;
    let confirmedPaise = 0;

    for (const v of validRows) {
      if (!v.account.principalAmount || v.account.principalAmount < v.account.overdueAmount) {
        v.account.principalAmount = v.account.overdueAmount;
      }
      const p: PaymentRecord = {
        id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        agencyId: v.account.agencyId || actor.agencyId || 'ag-1',
        accountId: v.account.id,
        portfolioId: v.account.portfolioId || null,
        receiptNo: `RCPT-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`,
        transactionRef: v.transactionRef,
        accountNumber: v.account.accountNumber,
        customerName: v.account.customerName,
        amount: v.amount,
        mode: v.mode,
        status: 'Cleared',
        collectedById: actor.userId,
        collectedBy: actor.userName,
        paidAt: v.paidAt,
        campaign: v.account.campaign || '',
        remarks: v.remarks || 'Batch import',
        batchId,
        updatedAt: nowIso,
        updatedBy: actor.userName,
      };
      mockDb.payments.unshift(p);
      recomputeAccountCollectionState(v.account);
      p.paymentType = v.account.overdueAmount === 0 ? 'Full' : 'Partial';
      confirmedPaise += toPaise(v.amount);
    }

    const batch: PaymentBatch = {
      id: batchId,
      agencyId: actor.agencyId || 'ag-1',
      fileName: sanitizeString(parsed.data.fileName),
      uploadedById: actor.userId,
      uploadedByName: actor.userName,
      totalRows: parsed.data.rows.length,
      confirmedCount: validRows.length,
      failedCount: errors.length,
      confirmedAmount: fromPaise(confirmedPaise),
      validationStatus: errors.length === 0 ? 'Validated' : validRows.length > 0 ? 'Partial' : 'Failed',
      errorsJson: errors,
      createdAt: nowIso,
    };
    mockDb.paymentBatches.unshift(batch);
    saveDatabase();

    res.status(201).json({ batch });
  });

  return router;
}
