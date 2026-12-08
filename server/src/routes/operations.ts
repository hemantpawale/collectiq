import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import {
  applySnapshotToMemory,
  DB_FILE_PATH,
  PersistedDatabase,
  saveDatabase,
  snapshotDatabase,
} from '../data/persistence.ts';
import { CredentialAuditAction } from '../types.ts';
import { telephonyStore } from '../telephony/store.ts';
import { canAccessCallRecord } from '../telephony/access.ts';
import { normalizeToE164 } from '../telephony/phone.ts';
import { createTelephonyProvider } from '../telephony/provider.ts';
import {
  authenticate,
  AuthedRequest,
  isSuperAdminRole,
  requireActiveSubscription,
  requireRole,
  sanitizeString,
} from '../middleware/auth.ts';
import { isSimulatorEnabled, setSimulatorEnabled } from '../socket/realtime.ts';

const router = Router();

router.use(authenticate, (req: AuthedRequest, res, next) => {
  if (req.path.startsWith('/superadmin')) {
    next();
    return;
  }
  requireActiveSubscription(req, res, next);
});

async function assertVobizOwnership(phoneE164: string): Promise<string | null> {
  if (process.env.TELEPHONY_PROVIDER !== 'vobiz') return null;
  try {
    const prov = createTelephonyProvider();
    const owned = await prov.getPurchasedNumbers();
    if (owned.length > 0 && !owned.some((n) => n.number === phoneE164)) {
      return `Number ${phoneE164} is not owned by this VOBIZ account`;
    }
  } catch {
    // Allow if VOBIZ API is temporarily unreachable
  }
  return null;
}

// Agent detail
router.get('/agents/:id', authenticate, (req, res) => {
  const idOrName = sanitizeString(req.params.id);
  const agent = mockDb.agents.find((a) => a.id === idOrName || a.name === idOrName);
  if (!agent) {
    res.status(404).json({ error: 'Agent not found' });
    return;
  }
  const assignedAccounts = mockDb.accounts.filter((a) => a.agentId === agent.id);
  const recentActivity = mockDb.history.filter((h) => h.actor === agent.name).slice(0, 15);
  res.json({ agent, assignedAccounts, recentActivity });
});

// Field Work & FOS detail
router.get('/field-work', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const officers = mockDb.fos.filter((f) =>
    !userAgencyId ? true : ((f as { agencyId?: string | null }).agencyId || 'ag-1') === userAgencyId,
  );
  res.json({ officers });
});

router.get('/field-work/:id', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const idOrName = sanitizeString(req.params.id);
  const officer = mockDb.fos.find(
    (f) =>
      (f.id === idOrName || f.name === idOrName) &&
      (!userAgencyId || ((f as { agencyId?: string | null }).agencyId || 'ag-1') === userAgencyId),
  );
  if (!officer) {
    res.status(404).json({ error: 'FOS officer not found' });
    return;
  }
  const assignedAccounts = mockDb.accounts.filter(
    (a) => a.fosId === officer.id && (!userAgencyId || (a.agencyId || 'ag-1') === userAgencyId),
  );
  const recentActivity = mockDb.history
    .filter((h) => h.actor === officer.name && (!userAgencyId || ((h as { agencyId?: string | null }).agencyId || 'ag-1') === userAgencyId))
    .slice(0, 15);
  res.json({ officer, assignedAccounts, recentActivity });
});

// Topbar interactive panels (strictly scoped by agency_id)
router.get('/topbar/panels', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const matchAgency = (item: { agencyId?: string | null }) =>
    !userAgencyId ? true : (item.agencyId || 'ag-1') === userAgencyId;

  const liveTelephonyCalls = telephonyStore.calls
    .filter((c) => ['initiated', 'ringing', 'in-progress', 'queued'].includes(c.status))
    .filter((c) => !userAgencyId || !c.agencyId || c.agencyId === userAgencyId)
    .map((c) => ({
      id: c.id,
      agencyId: c.agencyId || userAgencyId,
      agentName: c.agentName || 'Agent',
      accountNumber: c.accountNumber || c.maskedTo || 'Outbound',
      customerName: c.customerName || c.maskedTo || 'Caller',
      status: c.status === 'in-progress' ? ('Connected' as const) : ('Ringing' as const),
      durationSec: c.durationSec || 0,
      direction: c.direction === 'inbound' ? ('Inbound' as const) : ('Outbound' as const),
    }));

  const combinedCalls = [
    ...liveTelephonyCalls,
    ...mockDb.activeCalls.filter(
      (a) => matchAgency(a) && !liveTelephonyCalls.some((l) => l.id === a.id),
    ),
  ];

  const liveEndpoints = telephonyStore.endpoints
    .filter((ep) => ep.endpointId !== 'vobiz-ep-01' && !ep.endpointId?.startsWith('mock-'))
    .map((ep) => ({
      id: ep.id,
      agencyId: userAgencyId,
      label: `WebRTC Softphone (${ep.username})`,
      type: 'SIP / WebRTC' as const,
      owner: ep.agentName || 'Agent',
      status: ep.registered ? ('Online' as const) : ('Offline' as const),
      latencyMs: ep.registered ? 28 : 0,
    }));

  const combinedDevices = [...liveEndpoints, ...mockDb.devices.filter(matchAgency)];
  const activeShares = mockDb.screenShares.filter(matchAgency);

  res.json({
    notifications: mockDb.notifications.filter(matchAgency),
    activeCalls: combinedCalls,
    devices: combinedDevices,
    screenShares: activeShares,
    badgeCounts: {
      calls: combinedCalls.length,
      devices: combinedDevices.filter((d) => d.status === 'Online').length,
      screenShare: activeShares.length,
      notifications: mockDb.notifications.filter((n) => !n.read && matchAgency(n)).length,
    },
  });
});

router.post('/topbar/screen-share/start', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const accountNumber = sanitizeString(req.body?.accountNumber) || 'Workspace';
  const entry = {
    id: `ss-${Date.now()}`,
    agencyId: userAgencyId,
    agentName: req.user?.name || 'Agent',
    supervisorName: 'Live Monitor',
    accountNumber,
    startedAt: new Date().toISOString(),
  };
  mockDb.screenShares = [
    entry,
    ...mockDb.screenShares.filter((s) => s.agentName !== entry.agentName),
  ];
  res.status(201).json({ screenShare: entry, screenShares: mockDb.screenShares });
});

router.delete('/topbar/screen-share/:id', authenticate, (req: AuthedRequest, res) => {
  mockDb.screenShares = mockDb.screenShares.filter((s) => s.id !== req.params.id);
  res.json({ ok: true, screenShares: mockDb.screenShares });
});

router.patch('/topbar/notifications/:id/read', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const matchAgency = (item: { agencyId?: string | null }) =>
    !userAgencyId ? true : (item.agencyId || 'ag-1') === userAgencyId;
  const item = mockDb.notifications.find((n) => n.id === req.params.id && matchAgency(n));
  if (!item) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  item.read = true;
  res.json({
    notifications: mockDb.notifications.filter(matchAgency),
    badgeCounts: mockDb.getBadgeCounts(userAgencyId),
  });
});

router.post('/topbar/notifications/read-all', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const matchAgency = (item: { agencyId?: string | null }) =>
    !userAgencyId ? true : (item.agencyId || 'ag-1') === userAgencyId;
  mockDb.notifications.filter(matchAgency).forEach((n) => {
    n.read = true;
  });
  res.json({
    notifications: mockDb.notifications.filter(matchAgency),
    badgeCounts: mockDb.getBadgeCounts(userAgencyId),
  });
});

// Tasks
router.get('/tasks', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const tasks = !userAgencyId
    ? mockDb.tasks
    : mockDb.tasks.filter((t) => (t.agencyId || 'ag-1') === userAgencyId);
  res.json({ tasks });
});

const createTaskSchema = z.object({
  title: z.string().trim().min(1),
  description: z.string().default(''),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).default('Medium'),
  assignee: z.string().trim().min(1),
  accountNumber: z.string().default(''),
  dueDate: z.string().default(() => new Date().toISOString().slice(0, 10)),
});

router.post('/tasks', authenticate, (req: AuthedRequest, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task payload' });
    return;
  }
  const newTask = {
    id: `tsk-${Date.now()}`,
    agencyId: req.user?.agencyId ?? 'ag-1',
    title: sanitizeString(parsed.data.title),
    description: sanitizeString(parsed.data.description),
    column: 'todo' as const,
    priority: parsed.data.priority,
    assignee: sanitizeString(parsed.data.assignee),
    accountNumber: sanitizeString(parsed.data.accountNumber),
    dueDate: parsed.data.dueDate,
    tags: [parsed.data.priority],
  };
  mockDb.tasks.unshift(newTask);
  saveDatabase();
  res.status(201).json({ task: newTask });
});

const patchTaskSchema = z.object({
  column: z.enum(['todo', 'in_progress', 'review', 'done']).optional(),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).optional(),
});

router.patch('/tasks/:id', authenticate, (req, res) => {
  const parsed = patchTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task update' });
    return;
  }
  const task = mockDb.tasks.find((t) => t.id === req.params.id);
  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  if (parsed.data.column) task.column = parsed.data.column;
  if (parsed.data.priority) task.priority = parsed.data.priority;
  saveDatabase();
  res.json({ task });
});

router.delete('/tasks/:id', authenticate, (req, res) => {
  const idx = mockDb.tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  mockDb.tasks.splice(idx, 1);
  saveDatabase();
  res.json({ deleted: true });
});

// Payments (computed dynamically from real payment receipts & portfolio targets)
router.get('/payments', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const payments = !userAgencyId
    ? mockDb.payments
    : mockDb.payments.filter((p) => (p.agencyId || 'ag-1') === userAgencyId);

  let collectionVsTarget: Array<{ label: string; collected: number; target: number }> = [];
  if (payments.length > 0) {
    const nowMs = Date.now();
    const totalOverdueLakhs =
      mockDb.accounts
        .filter((a) => !userAgencyId || (a.agencyId || 'ag-1') === userAgencyId)
        .reduce((s, a) => s + (a.overdueAmount || 0), 0) / 100000;
    const weeklyTarget = Number(Math.max(1, totalOverdueLakhs / 4).toFixed(2));
    collectionVsTarget = [0, 1, 2, 3].map((wkIdx) => {
      const startMs = nowMs - (4 - wkIdx) * 7 * 86400000;
      const endMs = nowMs - (3 - wkIdx) * 7 * 86400000;
      const collectedLakhs =
        payments
          .filter((p) => {
            const t = Date.parse(p.paidAt || '');
            return !Number.isNaN(t) && t >= startMs && t < endMs;
          })
          .reduce((s, p) => s + p.amount, 0) / 100000;
      return {
        label: `Week ${wkIdx + 1}`,
        collected: Number(collectedLakhs.toFixed(2)),
        target: weeklyTarget,
      };
    });
  }

  res.json({ payments, collectionVsTarget });
});

router.post('/payments', authenticate, (req: AuthedRequest, res) => {
  const schema = z.object({
    accountNumber: z.string().min(2),
    customerName: z.string().min(2),
    amount: z.number().positive(),
    mode: z.enum(['UPI', 'NEFT', 'Cash', 'Cheque']),
    receiptNo: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payment receipt payload' });
    return;
  }
  const nowIso = new Date().toISOString();
  const accNum = sanitizeString(parsed.data.accountNumber);
  const acc = mockDb.accounts.find((a) => a.accountNumber === accNum);
  const receipt = {
    id: `pay-${Date.now()}`,
    receiptNo: sanitizeString(parsed.data.receiptNo || `RCPT-${Date.now().toString().slice(-6)}`),
    accountNumber: accNum,
    customerName: sanitizeString(parsed.data.customerName),
    amount: Number(parsed.data.amount),
    mode: parsed.data.mode,
    status: 'Cleared' as const,
    collectedBy: req.user?.name || 'Agent',
    paidAt: nowIso.slice(0, 10),
    campaign: acc?.campaign || 'Direct Recovery',
    agencyId: req.user?.agencyId || 'ag-1',
  };
  mockDb.payments.unshift(receipt);
  if (acc) {
    acc.overdueAmount = Math.max(0, (acc.overdueAmount || 0) - receipt.amount);
    if (acc.overdueAmount === 0) acc.disposition = 'PAID';
  }
  mockDb.history.unshift({
    id: `his-pay-${Date.now()}`,
    accountNumber: receipt.accountNumber,
    customerName: receipt.customerName,
    actor: req.user?.name || 'Agent',
    actorRole: req.user?.role || 'Agent',
    type: 'Payment',
    summary: `Recorded ${receipt.mode} payment of ₹${receipt.amount.toLocaleString('en-IN')} (${receipt.receiptNo})`,
    timestamp: nowIso,
  });
  saveDatabase();
  res.status(201).json({ payment: receipt });
});

// Reports
router.get('/reports', authenticate, (req: AuthedRequest, res) => {
  const type = sanitizeString(req.query.type) || 'dpd-summary';
  const preset = sanitizeString(req.query.preset) || '30d';
  const cutoffDays = preset === 'today' ? 1 : preset === '7d' ? 7 : 30;
  const cutoffIso = new Date(Date.now() - cutoffDays * 86400000).toISOString();

  if (type === 'calling-report') {
    const telephonyRows = telephonyStore.calls
      .filter((c) => canAccessCallRecord(req.user, c) && (!c.startedAt || c.startedAt >= cutoffIso))
      .map((c) => {
        const recStatus = c.recordingStatus;
        const refMs = Date.parse(c.endedAt || c.startedAt || '');
        const isExpired = Number.isFinite(refMs) && Date.now() - refMs > 30 * 60 * 1000;
        const recordingLabel =
          c.recordingReady || recStatus === 'available' || recStatus === 'ready'
            ? 'Recorded'
            : recStatus === 'failed' || recStatus === 'invalid'
              ? 'Failed'
              : recStatus === 'not_recorded' || recStatus === 'none' || isExpired
                ? 'Not recorded'
                : 'Pending';
        return {
          callUuid: c.callUuid,
          startedAt: c.startedAt.slice(0, 19).replace('T', ' '),
          direction: c.direction,
          accountNumber: c.accountNumber || 'N/A',
          customerName: c.customerName || c.maskedTo,
          agentName: c.agentName,
          status: c.status,
          durationSec: c.billableSeconds ?? c.talkSeconds ?? c.durationSec,
          disposition: c.disposition || 'PENDING',
          remarks: c.wrapUpNotes || 'Pending remark',
          recording: recordingLabel,
        };
      });
    res.json({ type, rows: telephonyRows });
    return;
  }
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const matchAgency = (item: { agencyId?: string | null }) =>
    !userAgencyId ? true : (item.agencyId || 'ag-1') === userAgencyId;

  if (type === 'agent-performance') {
    res.json({ type, rows: mockDb.agents.filter(matchAgency) });
    return;
  }
  if (type === 'payments') {
    res.json({
      type,
      rows: mockDb.payments.filter((p) => matchAgency(p) && (!p.paidAt || p.paidAt >= cutoffIso.slice(0, 10))),
    });
    return;
  }
  res.json({ type, rows: mockDb.accounts.filter(matchAgency).slice(0, 60) });
});

// History
router.get('/history', authenticate, (req: AuthedRequest, res) => {
  const userAgencyId = req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
  const search = sanitizeString(req.query.search).toLowerCase();
  const type = sanitizeString(req.query.type);
  const items = mockDb.history.filter((h) => {
    if (userAgencyId && ((h as { agencyId?: string | null }).agencyId || 'ag-1') !== userAgencyId) return false;
    if (type && type !== 'All' && h.type !== type) return false;
    if (search && !`${h.accountNumber} ${h.customerName} ${h.actor} ${h.summary}`.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });
  res.json({ history: items });
});

// Admin Live Data Simulator Toggle (Super Admin only)
router.get('/admin/simulator', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), (_req, res) => {
  res.json({ enabled: isSimulatorEnabled() });
});

router.post('/admin/simulator/toggle', authenticate, requireRole('Super Admin'), (req, res) => {
  const next = typeof req.body?.enabled === 'boolean' ? req.body.enabled : !isSimulatorEnabled();
  setSimulatorEnabled(next);
  res.json({ enabled: isSimulatorEnabled() });
});

function validatePasswordPolicy(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters long';
  if (!/[A-Z]/.test(password)) return 'Password must include at least one uppercase letter';
  if (!/[a-z]/.test(password)) return 'Password must include at least one lowercase letter';
  if (!/[0-9]/.test(password)) return 'Password must include at least one number';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include at least one special character';
  return null;
}

function recordCredentialAudit(params: {
  req: AuthedRequest;
  targetUserId: string;
  agencyId: string | null;
  actionType: CredentialAuditAction;
  oldEmail?: string | null;
  newEmail?: string | null;
}) {
  mockDb.credentialAuditLogs.unshift({
    id: `caud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    actorUserId: params.req.user?.sub || 'usr-0',
    targetUserId: params.targetUserId,
    agencyId: params.agencyId,
    actionType: params.actionType,
    oldEmail: params.oldEmail ?? null,
    newEmail: params.newEmail ?? null,
    ipAddress: params.req.ip || params.req.socket?.remoteAddress || null,
    userAgent: typeof params.req.headers['user-agent'] === 'string' ? params.req.headers['user-agent'] : null,
    createdAt: new Date().toISOString(),
  });
}

// ── Agencies CRUD (Super Admin exclusive for create/edit/delete; Agency Admin sees own agency) ──
const createAgencySchema = z.object({
  agencyName: z.string().min(2),
  registrationNumber: z.string().optional(),
  contactEmail: z.string().email(),
  contactPhone: z.string().min(6),
  maxSeats: z.number().int().min(1).default(1),
  status: z.enum(['active', 'suspended']).default('active'),
});

function buildAgencySubscriptionSummary(agencyId: string) {
  const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === agencyId);
  if (!sub) return null;
  const plan = mockDb.subscriptionPlans.find((p) => p.id === sub.planId);
  const agencyUserIds = new Set(mockDb.users.filter((u) => u.agencyId === agencyId).map((u) => u.id));
  const liveCreditsUsed = Number(
    telephonyStore.calls
      .filter((c) => c.agencyId === agencyId || (c.userId && agencyUserIds.has(c.userId)) || (c.agentId && agencyUserIds.has(c.agentId)))
      .reduce((sum, c) => sum + (c.callCost ?? c.costInr ?? 0), 0)
      .toFixed(2),
  );
  sub.creditsUsed = liveCreditsUsed;
  const endMs = new Date(sub.endDate).getTime();
  const daysRemaining = Number.isFinite(endMs)
    ? Math.max(0, Math.ceil((endMs - Date.now()) / 86400000))
    : 0;
  return {
    ...sub,
    planName: plan?.planName || sub.planId,
    includedCallingDids: plan?.includedCallingDids ?? 0,
    daysRemaining,
    creditsUsed: liveCreditsUsed,
  };
}

function countEmployeeSeatsUsed(agencyId: string): number {
  return mockDb.users.filter(
    (u) =>
      u.agencyId === agencyId &&
      u.active &&
      u.role !== 'Agency Admin' &&
      u.role !== 'Admin',
  ).length;
}

function generateNextAgencyId(): string {
  let maxNum = 0;
  for (const a of mockDb.agencies) {
    const match = /^Agency(\d+)$/i.exec(a.id);
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `Agency${String(maxNum + 1).padStart(3, '0')}`;
}

router.get('/admin/agencies', authenticate, requireRole('Super Admin', 'Agency Admin', 'Admin', 'Manager'), (req: AuthedRequest, res) => {
  const isSuper = isSuperAdminRole(req.user?.role);
  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;

  const visibleAgencies = isSuper
    ? mockDb.agencies.filter((a) => !a.deletedAt)
    : mockDb.agencies.filter((a) => !a.deletedAt && a.id === scopedAgencyId);

  const enriched = visibleAgencies.map((a) => {
    const primaryAdminUser =
      mockDb.users.find((u) => u.agencyId === a.id && (u.role === 'Agency Admin' || u.role === 'Admin')) || null;
    const primaryAdminDid = primaryAdminUser
      ? mockDb.assignedNumbers.find(
          (n) => n.assignedUserId === primaryAdminUser.id && n.agencyId === a.id && n.status === 'active',
        )?.phoneNumber || null
      : null;
    const subSummary = buildAgencySubscriptionSummary(a.id);
    const agencyUserIds = new Set(mockDb.users.filter((u) => u.agencyId === a.id).map((u) => u.id));
    const agencyCalls = telephonyStore.calls.filter(
      (c) =>
        c.agencyId === a.id ||
        (c.userId && agencyUserIds.has(c.userId)) ||
        (c.agentId && agencyUserIds.has(c.agentId)),
    );
    return {
      ...a,
      usedSeats: countEmployeeSeatsUsed(a.id),
      assignedNumbersCount: mockDb.assignedNumbers.filter((n) => n.agencyId === a.id && n.status === 'active').length,
      totalCalls: agencyCalls.length,
      totalCreditsUsed: subSummary?.creditsUsed ?? Number(agencyCalls.reduce((s, c) => s + (c.callCost ?? c.costInr ?? 0), 0).toFixed(2)),
      primaryAdmin: primaryAdminUser
        ? {
            id: primaryAdminUser.id,
            name: primaryAdminUser.name,
            email: primaryAdminUser.email,
            assignedDid: primaryAdminDid,
          }
        : null,
      subscription: subSummary,
    };
  });

  res.json({ agencies: enriched });
});

router.post('/admin/agencies', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const parsed = createAgencySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agency details' });
    return;
  }
  const cleanName = sanitizeString(parsed.data.agencyName);
  if (mockDb.agencies.some((a) => a.agencyName.toLowerCase() === cleanName.toLowerCase())) {
    res.status(409).json({ error: 'Agency name already exists' });
    return;
  }
  const selectedPlanId = typeof req.body.planId === 'string' && req.body.planId ? req.body.planId : '';
  const selectedPlan = selectedPlanId
    ? mockDb.subscriptionPlans.find((p) => p.id === selectedPlanId)
    : undefined;
  if (selectedPlanId && !selectedPlan) {
    res.status(404).json({ error: 'Selected subscription plan not found' });
    return;
  }
  const billingCycle = req.body.billingCycle === 'annual' ? 'annual' : 'monthly';

  const normPhone = normalizeToE164(parsed.data.contactPhone) || sanitizeString(parsed.data.contactPhone);
  const now = new Date().toISOString();
  const effectiveSeats = selectedPlan ? selectedPlan.maxEmployeeSeats : parsed.data.maxSeats;
  const agency = {
    id: generateNextAgencyId(),
    agencyName: cleanName,
    registrationNumber: parsed.data.registrationNumber ? sanitizeString(parsed.data.registrationNumber) : undefined,
    contactEmail: sanitizeString(parsed.data.contactEmail),
    contactPhone: normPhone,
    maxSeats: effectiveSeats,
    status: parsed.data.status,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.agencies.push(agency);

  if (selectedPlan) {
    const defaultPrice =
      billingCycle === 'annual'
        ? selectedPlan.annualPrice ?? selectedPlan.monthlyPrice * 12
        : selectedPlan.monthlyPrice;
    const customPriceRaw = Number(req.body.customPrice);
    const customPrice = Number.isFinite(customPriceRaw) && customPriceRaw >= 0 ? customPriceRaw : defaultPrice;
    const startDate = now.slice(0, 10);
    const endDate = new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000)
      .toISOString()
      .slice(0, 10);
    mockDb.agencySubscriptions.push({
      id: `sub-${Date.now()}`,
      agencyId: agency.id,
      planId: selectedPlan.id,
      billingCycle,
      customPrice,
      customMaxSeats: selectedPlan.maxEmployeeSeats,
      startDate,
      endDate,
      creditsAllocated: selectedPlan.includedVoiceCredits,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: req.user?.sub || 'usr-0',
      createdAt: now,
      updatedAt: now,
    });
  }
  saveDatabase();
  res.status(201).json({ agency: { ...agency, usedSeats: 0, assignedNumbersCount: 0 } });
});

router.patch('/admin/agencies/:id', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const agency = mockDb.agencies.find((a) => a.id === req.params.id);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }
  if (typeof req.body.agencyName === 'string' && req.body.agencyName.trim().length >= 2) {
    const cleanName = sanitizeString(req.body.agencyName);
    if (
      mockDb.agencies.some(
        (a) => a.id !== agency.id && a.agencyName.toLowerCase() === cleanName.toLowerCase(),
      )
    ) {
      res.status(409).json({ error: 'Agency name already exists' });
      return;
    }
    agency.agencyName = cleanName;
  }
  if (req.body.registrationNumber !== undefined) {
    agency.registrationNumber = sanitizeString(req.body.registrationNumber) || undefined;
  }
  if (typeof req.body.contactEmail === 'string' && req.body.contactEmail.includes('@')) {
    agency.contactEmail = sanitizeString(req.body.contactEmail);
  }
  if (typeof req.body.contactPhone === 'string' && req.body.contactPhone.trim()) {
    agency.contactPhone = normalizeToE164(req.body.contactPhone) || sanitizeString(req.body.contactPhone);
  }
  if (typeof req.body.maxSeats === 'number' && Number.isInteger(req.body.maxSeats) && req.body.maxSeats >= 1) {
    agency.maxSeats = req.body.maxSeats;
  }
  if (req.body.status === 'active' || req.body.status === 'suspended') {
    agency.status = req.body.status;
  }
  if (req.body.assignedDid !== undefined) {
    const rawDid = String(req.body.assignedDid || '').trim();
    let nextDid: string | null = null;
    if (rawDid) {
      const norm = normalizeToE164(rawDid);
      if (!norm) {
        res.status(400).json({ error: 'Invalid VOBIZ Calling DID (use 10-digit or E.164 format)' });
        return;
      }
      const ownErr = await assertVobizOwnership(norm);
      if (ownErr) {
        res.status(400).json({ error: ownErr });
        return;
      }
      nextDid = norm;
    }
    agency.defaultDid = nextDid;
    const cascadeToEmployees = req.body.cascadeToEmployees !== false;
    const targetUsers = cascadeToEmployees
      ? mockDb.users.filter((u) => u.agencyId === agency.id)
      : mockDb.users.filter((u) => u.agencyId === agency.id && (u.role === 'Agency Admin' || u.role === 'Admin'));
    for (const targetUser of targetUsers) {
      const syncRes = syncUserAssignedNumber(
        targetUser.id,
        agency.id,
        nextDid || undefined,
        req.user?.sub || 'usr-0',
      );
      if (!syncRes.ok) {
        res.status(syncRes.status).json({ error: syncRes.error });
        return;
      }
    }
  }
  agency.updatedAt = new Date().toISOString();
  saveDatabase();
  res.json({
    agency: {
      ...agency,
      usedSeats: countEmployeeSeatsUsed(agency.id),
      assignedNumbersCount: mockDb.assignedNumbers.filter((n) => n.agencyId === agency.id && n.status === 'active').length,
    },
  });
});

router.delete('/admin/agencies/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const agency = mockDb.agencies.find((a) => a.id === req.params.id && !a.deletedAt);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }
  const now = new Date().toISOString();
  agency.deletedAt = now;
  agency.deletedBy = req.user?.sub || 'usr-0';
  agency.deletionReason = typeof req.body?.reason === 'string' ? req.body.reason : 'Super Admin archived agency';
  agency.status = 'suspended';
  agency.updatedAt = now;
  mockDb.auditLogs.unshift({
    id: `aud-${Date.now()}`,
    userId: req.user?.sub || 'usr-0',
    userName: req.user?.name || 'Super Admin',
    role: req.user?.role,
    action: 'agency_soft_deleted',
    entity: 'agency',
    entityId: agency.id,
    beforeJson: { agencyName: agency.agencyName, status: 'active' },
    afterJson: { deletedAt: now, status: 'suspended' },
    detailsJson: { agencyName: agency.agencyName },
    createdAt: now,
  });
  saveDatabase();
  res.json({ deleted: true, softDeleted: true });
});

const onboardAgencySchema = z.object({
  agencyName: z.string().min(2),
  registrationNumber: z.string().optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().optional(),
  maxSeats: z.number().int().min(1).default(5),
  status: z.enum(['active', 'suspended']).default('active'),
  assignedDid: z.string().optional(),
});

// ── Super Admin: Onboard Agency + Primary Agency Admin + Atomic DID Linkage ──
router.post('/superadmin/agencies', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const parsed = onboardAgencySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agency details' });
    return;
  }
  const cleanName = sanitizeString(parsed.data.agencyName);
  if (mockDb.agencies.some((a) => a.agencyName.toLowerCase() === cleanName.toLowerCase())) {
    res.status(409).json({ error: 'Agency name already exists' });
    return;
  }

  const adminName = typeof req.body.adminName === 'string' ? sanitizeString(req.body.adminName) : '';
  const adminEmail = typeof req.body.adminEmail === 'string' ? sanitizeString(req.body.adminEmail) : '';
  const adminPassword = typeof req.body.adminPassword === 'string' ? req.body.adminPassword : '';

  if (adminEmail || adminPassword || adminName) {
    if (!adminName || adminName.length < 2 || !adminEmail.includes('@')) {
      res.status(400).json({ error: 'Primary Agency Admin name and valid email are required' });
      return;
    }
    if (mockDb.users.some((u) => u.email.toLowerCase() === adminEmail.toLowerCase())) {
      res.status(409).json({ error: 'Primary Agency Admin email is already in use' });
      return;
    }
    const policyError = validatePasswordPolicy(adminPassword);
    if (policyError) {
      res.status(400).json({ error: policyError });
      return;
    }
  }

  const rawDid = String(req.body.assignedDid || req.body.assignedMobileNumber || '').trim();
  let normalizedDid: string | undefined;
  if (rawDid) {
    const norm = normalizeToE164(rawDid);
    if (!norm) {
      res.status(400).json({ error: 'Invalid VOBIZ Calling DID (use 10-digit or E.164 format)' });
      return;
    }
    const ownErr = await assertVobizOwnership(norm);
    if (ownErr) {
      res.status(400).json({ error: ownErr });
      return;
    }
    normalizedDid = norm;
  }

  const selectedPlanId = typeof req.body.planId === 'string' && req.body.planId ? req.body.planId : '';
  const selectedPlan = selectedPlanId
    ? mockDb.subscriptionPlans.find((p) => p.id === selectedPlanId)
    : undefined;
  if (selectedPlanId && !selectedPlan) {
    res.status(404).json({ error: 'Selected subscription plan not found' });
    return;
  }
  const billingCycle = req.body.billingCycle === 'annual' ? 'annual' : 'monthly';

  const contactEmail = parsed.data.contactEmail || adminEmail || `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '')}@agency.local`;
  const contactPhone =
    (parsed.data.contactPhone ? normalizeToE164(parsed.data.contactPhone) || sanitizeString(parsed.data.contactPhone) : null) ||
    normalizedDid ||
    '+910000000000';
  const now = new Date().toISOString();
  const effectiveSeats = selectedPlan ? selectedPlan.maxEmployeeSeats : parsed.data.maxSeats;
  const agency = {
    id: generateNextAgencyId(),
    agencyName: cleanName,
    registrationNumber: parsed.data.registrationNumber ? sanitizeString(parsed.data.registrationNumber) : undefined,
    contactEmail: sanitizeString(contactEmail),
    contactPhone,
    defaultDid: normalizedDid || null,
    maxSeats: effectiveSeats,
    status: parsed.data.status,
    subscriptionStatus: (selectedPlan ? 'active' : 'pending') as 'active' | 'pending',
    planId: selectedPlan ? selectedPlan.id : null,
    planName: selectedPlan ? selectedPlan.planName : null,
    planStartDate: selectedPlan ? now.slice(0, 10) : null,
    renewalDate: selectedPlan
      ? new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000).toISOString().slice(0, 10)
      : null,
    seatsTotal: selectedPlan ? selectedPlan.maxEmployeeSeats : effectiveSeats,
    seatsUsed: 1,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.agencies.push(agency);

  if (selectedPlan) {
    const defaultPrice =
      billingCycle === 'annual'
        ? selectedPlan.annualPrice ?? selectedPlan.monthlyPrice * 12
        : selectedPlan.monthlyPrice;
    const customPriceRaw = Number(req.body.customPrice);
    const customPrice = Number.isFinite(customPriceRaw) && customPriceRaw >= 0 ? customPriceRaw : defaultPrice;
    const startDate = now.slice(0, 10);
    const endDate = new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000)
      .toISOString()
      .slice(0, 10);
    mockDb.agencySubscriptions.push({
      id: `sub-${Date.now()}`,
      agencyId: agency.id,
      planId: selectedPlan.id,
      billingCycle,
      customPrice,
      customMaxSeats: selectedPlan.maxEmployeeSeats,
      startDate,
      endDate,
      creditsAllocated: selectedPlan.includedVoiceCredits,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: req.user?.sub || 'usr-0',
      createdAt: now,
      updatedAt: now,
    });
  }

  let primaryAdmin: { id: string; name: string; email: string; assignedDid?: string | null } | null = null;
  if (adminEmail && adminPassword && adminName) {
    const initials = adminName
      .split(' ')
      .map((p) => p[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
    const adminUser = {
      id: `usr-${Date.now()}`,
      agencyId: agency.id,
      name: adminName,
      email: adminEmail,
      passwordHash: bcrypt.hashSync(adminPassword, 12),
      role: 'Agency Admin' as const,
      status: 'Available' as const,
      appearance: 'light' as const,
      team: 'Operations HQ',
      assignedMobileNumber: normalizedDid,
      avatarInitials: initials,
      active: true,
      lastLogin: now,
      hasCompletedOnboarding: false,
      credentialsUpdatedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    mockDb.users.push(adminUser);
    if (normalizedDid) {
      syncUserAssignedNumber(adminUser.id, agency.id, normalizedDid, req.user?.sub || 'usr-0');
    }
    primaryAdmin = {
      id: adminUser.id,
      name: adminUser.name,
      email: adminUser.email,
      assignedDid: normalizedDid || null,
    };
    recordCredentialAudit({
      req,
      targetUserId: adminUser.id,
      agencyId: agency.id,
      actionType: 'admin_created',
      newEmail: adminUser.email,
    });
  }

  saveDatabase();
  res.status(201).json({
    agency: {
      ...agency,
      usedSeats: 0,
      assignedNumbersCount: mockDb.assignedNumbers.filter((n) => n.agencyId === agency.id && n.status === 'active').length,
      primaryAdmin,
      subscription: buildAgencySubscriptionSummary(agency.id),
    },
  });
});

const bulkEmployeeItemSchema = z.object({
  employeeCode: z.string().optional(),
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(1),
  role: z.enum(['Agency Admin', 'Employee', 'Manager', 'Agent', 'FOS']).default('Employee'),
  team: z.string().optional(),
  assignedMobileNumber: z.string().optional(),
});

interface PreparedEmployee {
  employeeCode?: string;
  name: string;
  email: string;
  password: string;
  role: 'Agency Admin' | 'Employee' | 'Manager' | 'Agent' | 'FOS';
  team: string;
  assignedMobileNumber?: string;
}

async function prepareBulkEmployees(
  rawList: unknown,
  defaultDid: string | undefined,
  reservedEmails: Set<string>,
): Promise<{ ok: true; employees: PreparedEmployee[] } | { ok: false; status: number; error: string }> {
  if (!Array.isArray(rawList)) {
    return { ok: true, employees: [] };
  }
  const existingEmails = new Set(mockDb.users.map((u) => u.email.toLowerCase()));
  const batchEmails = new Set<string>();
  const prepared: PreparedEmployee[] = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const parsed = bulkEmployeeItemSchema.safeParse(rawList[i]);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        error: `Employee row #${i + 1} has invalid name, email, role, or password`,
      };
    }
    const cleanEmail = sanitizeString(parsed.data.email).toLowerCase();
    if (existingEmails.has(cleanEmail) || reservedEmails.has(cleanEmail) || batchEmails.has(cleanEmail)) {
      return {
        ok: false,
        status: 409,
        error: `Employee row #${i + 1} email (${parsed.data.email}) is already in use or duplicated`,
      };
    }
    const policyErr = validatePasswordPolicy(parsed.data.password);
    if (policyErr) {
      return {
        ok: false,
        status: 400,
        error: `Employee row #${i + 1} (${parsed.data.email}): ${policyErr}`,
      };
    }
    let empDid = defaultDid;
    if (parsed.data.assignedMobileNumber && parsed.data.assignedMobileNumber.trim()) {
      const norm = normalizeToE164(parsed.data.assignedMobileNumber);
      if (!norm) {
        return {
          ok: false,
          status: 400,
          error: `Employee row #${i + 1} has an invalid Calling DID`,
        };
      }
      const ownErr = await assertVobizOwnership(norm);
      if (ownErr) {
        return { ok: false, status: 400, error: ownErr };
      }
      empDid = norm;
    }
    batchEmails.add(cleanEmail);
    prepared.push({
      employeeCode: parsed.data.employeeCode ? sanitizeString(parsed.data.employeeCode) : undefined,
      name: sanitizeString(parsed.data.name),
      email: sanitizeString(parsed.data.email),
      password: parsed.data.password,
      role: parsed.data.role,
      team: parsed.data.team ? sanitizeString(parsed.data.team) : 'Operations',
      assignedMobileNumber: empDid,
    });
  }
  return { ok: true, employees: prepared };
}

function commitBulkEmployees(
  agencyId: string,
  prepared: PreparedEmployee[],
  actorId: string,
  now: string,
) {
  const created = [];
  const baseTs = Date.now();
  for (let i = 0; i < prepared.length; i += 1) {
    const item = prepared[i];
    const initials = item.name
      .split(' ')
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'EM';
    const empUser = {
      id: `usr-${baseTs}-${i + 1}`,
      employeeCode: item.employeeCode || `EMP-${String(i + 1).padStart(3, '0')}`,
      agencyId,
      name: item.name,
      email: item.email,
      passwordHash: bcrypt.hashSync(item.password, 12),
      role: item.role,
      status: 'Available' as const,
      appearance: 'light' as const,
      team: item.team,
      assignedMobileNumber: item.assignedMobileNumber,
      avatarInitials: initials,
      active: true,
      lastLogin: now,
      hasCompletedOnboarding: false,
      credentialsUpdatedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    mockDb.users.push(empUser);
    if (item.assignedMobileNumber) {
      syncUserAssignedNumber(empUser.id, agencyId, item.assignedMobileNumber, actorId);
    }
    const { passwordHash: _ph, ...safeEmp } = empUser;
    created.push(safeEmp);
  }
  return created;
}

// ── Atomic Full Onboarding: Agency + Primary Admin + Bulk Employees + Subscription + Shared DID ──
router.post('/superadmin/agencies/onboard-full', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const parsed = onboardAgencySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agency details' });
    return;
  }
  const cleanName = sanitizeString(parsed.data.agencyName);
  if (mockDb.agencies.some((a) => a.agencyName.toLowerCase() === cleanName.toLowerCase())) {
    res.status(409).json({ error: 'Agency name already exists' });
    return;
  }

  const adminName = typeof req.body.adminName === 'string' ? sanitizeString(req.body.adminName) : '';
  const adminEmail = typeof req.body.adminEmail === 'string' ? sanitizeString(req.body.adminEmail) : '';
  const adminPassword = typeof req.body.adminPassword === 'string' ? req.body.adminPassword : '';

  if (!adminName || adminName.length < 2 || !adminEmail.includes('@')) {
    res.status(400).json({ error: 'Primary Agency Admin name and valid email are required' });
    return;
  }
  if (mockDb.users.some((u) => u.email.toLowerCase() === adminEmail.toLowerCase())) {
    res.status(409).json({ error: 'Primary Agency Admin email is already in use' });
    return;
  }
  const adminPolicyErr = validatePasswordPolicy(adminPassword);
  if (adminPolicyErr) {
    res.status(400).json({ error: adminPolicyErr });
    return;
  }

  const rawDid = String(req.body.assignedDid || req.body.assignedMobileNumber || '').trim();
  let normalizedDid: string | undefined;
  if (rawDid) {
    const norm = normalizeToE164(rawDid);
    if (!norm) {
      res.status(400).json({ error: 'Invalid VOBIZ Calling DID (use 10-digit or E.164 format)' });
      return;
    }
    const ownErr = await assertVobizOwnership(norm);
    if (ownErr) {
      res.status(400).json({ error: ownErr });
      return;
    }
    normalizedDid = norm;
  }

  const selectedPlanId = typeof req.body.planId === 'string' && req.body.planId ? req.body.planId : '';
  const selectedPlan = selectedPlanId
    ? mockDb.subscriptionPlans.find((p) => p.id === selectedPlanId)
    : undefined;
  if (selectedPlanId && !selectedPlan) {
    res.status(404).json({ error: 'Selected subscription plan not found' });
    return;
  }
  const effectiveSeats = selectedPlan ? selectedPlan.maxEmployeeSeats : parsed.data.maxSeats;

  const prepRes = await prepareBulkEmployees(
    req.body.employees,
    normalizedDid,
    new Set([adminEmail.toLowerCase()]),
  );
  if (!prepRes.ok) {
    res.status(prepRes.status).json({ error: prepRes.error });
    return;
  }

  const employeeSeatsRequested = prepRes.employees.filter(
    (e) => e.role !== 'Agency Admin',
  ).length;
  if (employeeSeatsRequested > effectiveSeats) {
    res.status(409).json({
      error: `Selected plan allows max ${effectiveSeats} employee seats, but ${employeeSeatsRequested} employees were requested.`,
    });
    return;
  }

  const billingCycle = req.body.billingCycle === 'annual' ? 'annual' : 'monthly';
  const contactEmail = parsed.data.contactEmail || adminEmail;
  const contactPhone =
    (parsed.data.contactPhone ? normalizeToE164(parsed.data.contactPhone) || sanitizeString(parsed.data.contactPhone) : null) ||
    normalizedDid ||
    '+910000000000';
  const now = new Date().toISOString();
  const actorId = req.user?.sub || 'usr-0';

  const agency = {
    id: generateNextAgencyId(),
    agencyName: cleanName,
    registrationNumber: parsed.data.registrationNumber ? sanitizeString(parsed.data.registrationNumber) : undefined,
    contactEmail: sanitizeString(contactEmail),
    contactPhone,
    defaultDid: normalizedDid || null,
    maxSeats: effectiveSeats,
    status: parsed.data.status,
    subscriptionStatus: (selectedPlan ? 'active' : 'pending') as 'active' | 'pending',
    planId: selectedPlan ? selectedPlan.id : null,
    planName: selectedPlan ? selectedPlan.planName : null,
    planStartDate: selectedPlan ? now.slice(0, 10) : null,
    renewalDate: selectedPlan
      ? new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000).toISOString().slice(0, 10)
      : null,
    seatsTotal: selectedPlan ? selectedPlan.maxEmployeeSeats : effectiveSeats,
    seatsUsed: 1,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.agencies.push(agency);

  if (selectedPlan) {
    const defaultPrice =
      billingCycle === 'annual'
        ? selectedPlan.annualPrice ?? selectedPlan.monthlyPrice * 12
        : selectedPlan.monthlyPrice;
    const customPriceRaw = Number(req.body.customPrice);
    const customPrice = Number.isFinite(customPriceRaw) && customPriceRaw >= 0 ? customPriceRaw : defaultPrice;
    const startDate = now.slice(0, 10);
    const endDate = new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000)
      .toISOString()
      .slice(0, 10);
    mockDb.agencySubscriptions.push({
      id: `sub-${Date.now()}`,
      agencyId: agency.id,
      planId: selectedPlan.id,
      billingCycle,
      customPrice,
      customMaxSeats: selectedPlan.maxEmployeeSeats,
      startDate,
      endDate,
      creditsAllocated: selectedPlan.includedVoiceCredits,
      creditsUsed: 0,
      paymentStatus: 'paid',
      subscriptionStatus: 'active',
      updatedBy: actorId,
      createdAt: now,
      updatedAt: now,
    });
  }

  const initials = adminName
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'AA';
  const adminUser = {
    id: `usr-${Date.now()}`,
    agencyId: agency.id,
    name: adminName,
    email: adminEmail,
    passwordHash: bcrypt.hashSync(adminPassword, 12),
    role: 'Agency Admin' as const,
    status: 'Available' as const,
    appearance: 'light' as const,
    team: 'Operations HQ',
    assignedMobileNumber: normalizedDid,
    avatarInitials: initials,
    active: true,
    lastLogin: now,
    hasCompletedOnboarding: false,
    credentialsUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.users.push(adminUser);
  if (normalizedDid) {
    syncUserAssignedNumber(adminUser.id, agency.id, normalizedDid, actorId);
  }
  recordCredentialAudit({
    req,
    targetUserId: adminUser.id,
    agencyId: agency.id,
    actionType: 'admin_created',
    newEmail: adminUser.email,
  });

  const createdEmployees = commitBulkEmployees(agency.id, prepRes.employees, actorId, now);

  saveDatabase();
  res.status(201).json({
    agency: {
      ...agency,
      usedSeats: countEmployeeSeatsUsed(agency.id),
      assignedNumbersCount: mockDb.assignedNumbers.filter((n) => n.agencyId === agency.id && n.status === 'active').length,
      primaryAdmin: {
        id: adminUser.id,
        name: adminUser.name,
        email: adminUser.email,
        assignedDid: normalizedDid || null,
      },
      subscription: buildAgencySubscriptionSummary(agency.id),
    },
    createdEmployeesCount: createdEmployees.length,
    employees: createdEmployees,
  });
});

// ── Post-Onboarding Bulk Add / Import Employees ──
router.post('/superadmin/agencies/:id/employees/bulk', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const agency = mockDb.agencies.find((a) => a.id === req.params.id);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }
  if (!Array.isArray(req.body.employees) || req.body.employees.length === 0) {
    res.status(400).json({ error: 'Provide at least one employee row' });
    return;
  }

  const currentSeats = countEmployeeSeatsUsed(agency.id);
  const incomingEmployeeCount = req.body.employees.filter(
    (e: { role?: string }) => e?.role !== 'Agency Admin' && e?.role !== 'Admin',
  ).length;
  if (currentSeats + incomingEmployeeCount > agency.maxSeats) {
    res.status(409).json({
      error: `Seat limit (${agency.maxSeats}) exceeded: ${currentSeats} used + ${incomingEmployeeCount} new = ${currentSeats + incomingEmployeeCount}.`,
    });
    return;
  }

  const defaultDid = agency.defaultDid || undefined;
  const prepRes = await prepareBulkEmployees(req.body.employees, defaultDid, new Set());
  if (!prepRes.ok) {
    res.status(prepRes.status).json({ error: prepRes.error });
    return;
  }

  const now = new Date().toISOString();
  const created = commitBulkEmployees(agency.id, prepRes.employees, req.user?.sub || 'usr-0', now);
  saveDatabase();
  res.status(201).json({
    createdCount: created.length,
    employees: created,
  });
});

// ── Subscription Plans CRUD & Agency Subscription Assignment (Super Admin Exclusive) ──
const planSchema = z.object({
  planName: z.string().min(2),
  description: z.string().optional(),
  monthlyPrice: z.number().min(0),
  annualPrice: z.number().min(0).optional(),
  maxEmployeeSeats: z.number().int().min(1),
  includedCallingDids: z.number().int().min(0),
  includedVoiceCredits: z.number().min(0),
  overageRatePerMin: z.number().min(0).optional(),
  featuresJson: z.array(z.string()).default([]),
  status: z.enum(['active', 'archived']).default('active'),
});

router.get('/superadmin/subscription-plans', authenticate, requireRole('Super Admin'), (_req, res) => {
  const plans = mockDb.subscriptionPlans.map((p) => ({
    ...p,
    activeAgenciesCount: mockDb.agencySubscriptions.filter(
      (s) => s.planId === p.id && s.subscriptionStatus !== 'suspended',
    ).length,
  }));
  res.json({ plans });
});

router.post('/superadmin/subscription-plans', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid subscription plan fields' });
    return;
  }
  const cleanName = sanitizeString(parsed.data.planName);
  if (mockDb.subscriptionPlans.some((p) => p.planName.toLowerCase() === cleanName.toLowerCase())) {
    res.status(409).json({ error: 'Plan name already exists' });
    return;
  }
  const now = new Date().toISOString();
  const plan = {
    id: `plan-${Date.now()}`,
    planName: cleanName,
    description: parsed.data.description ? sanitizeString(parsed.data.description) : undefined,
    monthlyPrice: parsed.data.monthlyPrice,
    annualPrice: parsed.data.annualPrice,
    maxEmployeeSeats: parsed.data.maxEmployeeSeats,
    includedCallingDids: parsed.data.includedCallingDids,
    includedVoiceCredits: parsed.data.includedVoiceCredits,
    overageRatePerMin: parsed.data.overageRatePerMin,
    featuresJson: parsed.data.featuresJson.map((f) => sanitizeString(f)).filter(Boolean),
    status: parsed.data.status,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.subscriptionPlans.push(plan);
  saveDatabase();
  res.status(201).json({ plan: { ...plan, activeAgenciesCount: 0 } });
});

router.patch('/superadmin/subscription-plans/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const plan = mockDb.subscriptionPlans.find((p) => p.id === req.params.id);
  if (!plan) {
    res.status(404).json({ error: 'Subscription plan not found' });
    return;
  }
  if (typeof req.body.planName === 'string' && req.body.planName.trim().length >= 2) {
    const cleanName = sanitizeString(req.body.planName);
    if (mockDb.subscriptionPlans.some((p) => p.id !== plan.id && p.planName.toLowerCase() === cleanName.toLowerCase())) {
      res.status(409).json({ error: 'Plan name already exists' });
      return;
    }
    plan.planName = cleanName;
  }
  if (req.body.description !== undefined) plan.description = sanitizeString(req.body.description) || undefined;
  if (typeof req.body.monthlyPrice === 'number' && req.body.monthlyPrice >= 0) plan.monthlyPrice = req.body.monthlyPrice;
  if (typeof req.body.annualPrice === 'number' && req.body.annualPrice >= 0) plan.annualPrice = req.body.annualPrice;
  if (typeof req.body.maxEmployeeSeats === 'number' && req.body.maxEmployeeSeats >= 1) {
    plan.maxEmployeeSeats = Math.floor(req.body.maxEmployeeSeats);
  }
  if (typeof req.body.includedCallingDids === 'number' && req.body.includedCallingDids >= 0) {
    plan.includedCallingDids = Math.floor(req.body.includedCallingDids);
  }
  if (typeof req.body.includedVoiceCredits === 'number' && req.body.includedVoiceCredits >= 0) {
    plan.includedVoiceCredits = req.body.includedVoiceCredits;
  }
  if (typeof req.body.overageRatePerMin === 'number' && req.body.overageRatePerMin >= 0) {
    plan.overageRatePerMin = req.body.overageRatePerMin;
  }
  if (Array.isArray(req.body.featuresJson)) {
    plan.featuresJson = req.body.featuresJson.map((f: unknown) => sanitizeString(f)).filter(Boolean);
  }
  if (req.body.status === 'active' || req.body.status === 'archived') {
    plan.status = req.body.status;
  }
  plan.updatedAt = new Date().toISOString();

  if (req.body.applyToExisting === true) {
    for (const sub of mockDb.agencySubscriptions) {
      if (sub.planId === plan.id) {
        sub.customMaxSeats = plan.maxEmployeeSeats;
        sub.creditsAllocated = plan.includedVoiceCredits;
        sub.updatedAt = plan.updatedAt;
        const ag = mockDb.agencies.find((a) => a.id === sub.agencyId);
        if (ag) {
          ag.maxSeats = plan.maxEmployeeSeats;
          ag.updatedAt = plan.updatedAt;
        }
      }
    }
  }

  saveDatabase();
  res.json({
    plan: {
      ...plan,
      activeAgenciesCount: mockDb.agencySubscriptions.filter(
        (s) => s.planId === plan.id && s.subscriptionStatus !== 'suspended',
      ).length,
    },
  });
});

router.delete('/superadmin/subscription-plans/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const idx = mockDb.subscriptionPlans.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Subscription plan not found' });
    return;
  }
  const planId = mockDb.subscriptionPlans[idx].id;
  const activeCount = mockDb.agencySubscriptions.filter((s) => s.planId === planId).length;
  if (activeCount > 0) {
    res.status(409).json({
      error: `Cannot hard-delete plan while ${activeCount} agency subscription(s) reference it. Archive the plan instead.`,
    });
    return;
  }
  mockDb.subscriptionPlans.splice(idx, 1);
  saveDatabase();
  res.json({ deleted: true });
});

router.put('/superadmin/agencies/:id/subscription', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const agency = mockDb.agencies.find((a) => a.id === req.params.id);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }
  const plan = mockDb.subscriptionPlans.find((p) => p.id === req.body.planId);
  if (!plan) {
    res.status(404).json({ error: 'Subscription plan not found' });
    return;
  }
  const billingCycle = req.body.billingCycle === 'annual' ? 'annual' : 'monthly';
  const defaultPrice =
    billingCycle === 'annual' ? plan.annualPrice ?? plan.monthlyPrice * 12 : plan.monthlyPrice;
  const customPriceRaw = Number(req.body.customPrice);
  const customPrice =
    Number.isFinite(customPriceRaw) && customPriceRaw >= 0 ? customPriceRaw : defaultPrice;
  const customMaxSeatsRaw = Number(req.body.customMaxSeats);
  const customMaxSeats =
    Number.isInteger(customMaxSeatsRaw) && customMaxSeatsRaw >= 1
      ? customMaxSeatsRaw
      : plan.maxEmployeeSeats;
  const creditsAllocatedRaw = Number(req.body.creditsAllocated);
  const creditsAllocated =
    Number.isFinite(creditsAllocatedRaw) && creditsAllocatedRaw >= 0
      ? creditsAllocatedRaw
      : plan.includedVoiceCredits;

  const now = new Date();
  const nowIso = now.toISOString();
  const startDate =
    typeof req.body.startDate === 'string' && req.body.startDate
      ? req.body.startDate
      : nowIso.slice(0, 10);
  const endDate =
    typeof req.body.endDate === 'string' && req.body.endDate
      ? req.body.endDate
      : new Date(now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 86400000)
          .toISOString()
          .slice(0, 10);
  const paymentStatus = ['paid', 'pending', 'overdue', 'trial'].includes(req.body.paymentStatus)
    ? req.body.paymentStatus
    : 'paid';
  const subscriptionStatus = ['active', 'expiring_soon', 'expired', 'suspended'].includes(
    req.body.subscriptionStatus,
  )
    ? req.body.subscriptionStatus
    : 'active';

  let sub = mockDb.agencySubscriptions.find((s) => s.agencyId === agency.id);
  if (sub) {
    sub.planId = plan.id;
    sub.billingCycle = billingCycle;
    sub.customPrice = customPrice;
    sub.customMaxSeats = customMaxSeats;
    sub.startDate = startDate;
    sub.endDate = endDate;
    sub.creditsAllocated = creditsAllocated;
    sub.paymentStatus = paymentStatus;
    sub.subscriptionStatus = subscriptionStatus;
    sub.updatedBy = req.user?.sub || 'usr-0';
    sub.updatedAt = nowIso;
  } else {
    sub = {
      id: `sub-${Date.now()}`,
      agencyId: agency.id,
      planId: plan.id,
      billingCycle,
      customPrice,
      customMaxSeats,
      startDate,
      endDate,
      creditsAllocated,
      creditsUsed: 0,
      paymentStatus,
      subscriptionStatus,
      updatedBy: req.user?.sub || 'usr-0',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    mockDb.agencySubscriptions.push(sub);
  }

  // Sync agencies.maxSeats immediately
  agency.maxSeats = customMaxSeats;
  agency.updatedAt = nowIso;
  saveDatabase();

  res.json({ subscription: buildAgencySubscriptionSummary(agency.id), agency });
});

// ── Super Admin: Update User Credentials (Email / Password) with Audit Log & Session Invalidation ──
router.patch('/superadmin/users/:id/credentials', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  const nextEmailRaw = typeof req.body.email === 'string' ? sanitizeString(req.body.email) : undefined;
  const nextPassword = typeof req.body.password === 'string' && req.body.password.length > 0 ? req.body.password : undefined;

  if (!nextEmailRaw && !nextPassword) {
    res.status(400).json({ error: 'Provide a new email or new password to update' });
    return;
  }

  let emailChanged = false;
  const oldEmail = user.email;

  if (nextEmailRaw && nextEmailRaw.toLowerCase() !== user.email.toLowerCase()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmailRaw)) {
      res.status(400).json({ error: 'Invalid email format' });
      return;
    }
    const duplicate = mockDb.users.some(
      (u) => u.id !== user.id && u.email.toLowerCase() === nextEmailRaw.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({ error: 'Email is already registered to another user' });
      return;
    }
    emailChanged = true;
  }

  if (nextPassword) {
    const policyError = validatePasswordPolicy(nextPassword);
    if (policyError) {
      res.status(400).json({ error: policyError });
      return;
    }
    user.passwordHash = bcrypt.hashSync(nextPassword, 12);
  }

  if (emailChanged && nextEmailRaw) {
    user.email = nextEmailRaw;
  }

  const now = new Date().toISOString();
  user.credentialsUpdatedAt = now;
  user.updatedAt = now;

  const actionType: CredentialAuditAction =
    emailChanged && nextPassword
      ? 'email_and_password_updated'
      : emailChanged
        ? 'email_updated'
        : 'password_reset';

  recordCredentialAudit({
    req,
    targetUserId: user.id,
    agencyId: user.agencyId,
    actionType,
    oldEmail: emailChanged ? oldEmail : null,
    newEmail: emailChanged ? user.email : null,
  });

  saveDatabase();
  const { passwordHash: _, ...safe } = user;
  res.json({ user: safe, actionType });
});

router.get('/superadmin/agencies/:id/credential-audit-logs', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const agencyId = req.params.id;
  const logs = mockDb.credentialAuditLogs
    .filter((l) => l.agencyId === agencyId)
    .map((l) => ({
      ...l,
      actorName: mockDb.users.find((u) => u.id === l.actorUserId)?.name || l.actorUserId,
      targetName: mockDb.users.find((u) => u.id === l.targetUserId)?.name || l.targetUserId,
    }));
  res.json({ logs });
});

// ── Admin users CRUD (Super Admin exclusive — never exposes Super Admin or other tenants to child roles) ──
router.get('/admin/users', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const filterAgencyId = sanitizeString(req.query.agencyId);

  let users = mockDb.users;
  if (filterAgencyId && filterAgencyId !== 'all') {
    users = filterAgencyId === 'platform'
      ? users.filter((u) => u.agencyId === null)
      : users.filter((u) => u.agencyId === filterAgencyId);
  }

  res.json({
    users: users.map(({ passwordHash: _, ...safe }) => safe),
  });
});

// ── Agency Admin "My Employees" (Add, Edit, Permissions & Remove within own agency) ──
router.get('/agency/employees', authenticate, requireRole('Agency Admin', 'Admin'), (req: AuthedRequest, res) => {
  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;
  if (!scopedAgencyId) {
    res.status(403).json({ error: 'Agency context required' });
    return;
  }
  const agency = mockDb.agencies.find((a) => a.id === scopedAgencyId) || null;
  const employees = mockDb.users
    .filter((u) => u.agencyId === scopedAgencyId && u.role !== 'Super Admin')
    .map(({ passwordHash: _, ...safe }) => {
      const activeDid = mockDb.assignedNumbers.find(
        (n) => n.assignedUserId === safe.id && n.status === 'active',
      );
      return {
        ...safe,
        canUploadAndDelete: safe.canUploadAndDelete !== false,
        assignedCallingNumber: activeDid?.phoneNumber || agency?.defaultDid || null,
      };
    });

  res.json({ agency, employees });
});

router.post('/agency/employees', authenticate, requireRole('Agency Admin', 'Admin'), async (req: AuthedRequest, res) => {
  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;
  if (!scopedAgencyId) {
    res.status(403).json({ error: 'Agency context required' });
    return;
  }
  const agency = mockDb.agencies.find((a) => a.id === scopedAgencyId);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }

  const schema = z.object({
    name: z.string().min(2).max(100),
    email: z.string().email(),
    role: z.enum(['Manager', 'Agent', 'FOS', 'Employee']).default('Agent'),
    team: z.string().min(1).max(60).default('Operations'),
    password: z.string().min(6).default('Agent@12345'),
    personalMobile: z.string().optional(),
    address: z.string().optional(),
    canUploadAndDelete: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid employee details' });
    return;
  }

  const cleanEmail = sanitizeString(parsed.data.email).toLowerCase();
  if (mockDb.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const activeSeatCount = mockDb.users.filter((u) => u.agencyId === scopedAgencyId && u.active).length;
  const maxSeats = agency.seatsTotal || agency.maxSeats || 5;
  if (activeSeatCount >= maxSeats) {
    res.status(400).json({
      error: `Seat limit reached (${activeSeatCount}/${maxSeats}). Upgrade your plan to add more employees.`,
    });
    return;
  }

  const now = new Date().toISOString();
  const cleanName = sanitizeString(parsed.data.name);
  const initials = cleanName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const newUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    agencyId: scopedAgencyId,
    name: cleanName,
    email: cleanEmail,
    passwordHash: bcrypt.hashSync(parsed.data.password, 12),
    role: parsed.data.role,
    status: 'Available' as const,
    appearance: 'light' as const,
    team: sanitizeString(parsed.data.team),
    personalMobile: parsed.data.personalMobile ? sanitizeString(parsed.data.personalMobile) : undefined,
    address: parsed.data.address ? sanitizeString(parsed.data.address) : undefined,
    assignedMobileNumber: agency.defaultDid || undefined,
    avatarInitials: initials || 'AG',
    active: true,
    lastLogin: now,
    hasCompletedOnboarding: false,
    canUploadAndDelete: parsed.data.canUploadAndDelete,
    credentialsUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.users.push(newUser);
  agency.seatsUsed = activeSeatCount + 1;

  if (parsed.data.role === 'FOS') {
    mockDb.fos.push({
      id: `fos-${newUser.id}`,
      name: cleanName,
      phone: parsed.data.personalMobile || agency.defaultDid || '+919800000000',
      zone: sanitizeString(parsed.data.team),
      status: 'On Route',
      lat: 18.5204,
      lng: 73.8567,
      assignedAccounts: 0,
      visitedToday: 0,
      collectedToday: 0,
      batteryPct: 100,
      lastPing: now,
    });
  } else {
    mockDb.agents.push({
      id: `agp-${newUser.id}`,
      agencyId: scopedAgencyId,
      name: cleanName,
      team: sanitizeString(parsed.data.team),
      callsHandled: 0,
      ptpCount: 0,
      cbkCount: 0,
      collectedAmount: 0,
      conversionRate: 0,
      avgHandleTimeSec: 0,
      status: 'Available',
    });
  }

  // Provision dedicated WebRTC SIP endpoint for the new employee in live VOBIZ mode
  if (process.env.TELEPHONY_PROVIDER === 'vobiz') {
    const prov = createTelephonyProvider();
    const pass = `Sv${Math.random().toString(36).slice(2, 10)}A1`;
    const uname = `solvance${newUser.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6)}${Date.now().toString().slice(-4)}`;
    await prov.createEndpoint(uname, pass, newUser.id, newUser.name).catch(() => undefined);
  }

  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: scopedAgencyId,
    type: 'Allocation',
    accountNumber: cleanEmail,
    actor: req.user?.name || 'Agency Admin',
    summary: `Added ${parsed.data.role} "${cleanName}" (${cleanEmail})`,
    timestamp: now,
  });
  saveDatabase();

  const { passwordHash: _, ...safe } = newUser;
  res.status(201).json({
    employee: {
      ...safe,
      assignedCallingNumber: agency.defaultDid || null,
    },
  });
});

router.delete('/agency/employees/:id', authenticate, requireRole('Agency Admin', 'Admin'), (req: AuthedRequest, res) => {
  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;
  const target = mockDb.users.find((u) => u.id === req.params.id);

  if (!target || target.role === 'Super Admin' || !scopedAgencyId || target.agencyId !== scopedAgencyId) {
    res.status(404).json({ error: 'Employee not found within your agency.' });
    return;
  }
  if (target.id === currentUser?.id) {
    res.status(400).json({ error: 'You cannot delete your own Agency Admin account.' });
    return;
  }

  mockDb.users = mockDb.users.filter((u) => u.id !== target.id);
  mockDb.agents = mockDb.agents.filter((a) => a.id !== `agp-${target.id}`);
  mockDb.fos = mockDb.fos.filter((f) => f.id !== `fos-${target.id}`);
  for (const num of mockDb.assignedNumbers) {
    if (num.assignedUserId === target.id && num.agencyId === scopedAgencyId) {
      num.assignedUserId = null;
      num.status = 'unassigned';
    }
  }
  const agency = mockDb.agencies.find((a) => a.id === scopedAgencyId);
  if (agency) {
    agency.seatsUsed = mockDb.users.filter((u) => u.agencyId === scopedAgencyId && u.active).length;
  }
  mockDb.history.unshift({
    id: `hist-${Date.now()}`,
    agencyId: scopedAgencyId,
    type: 'Allocation',
    accountNumber: target.email,
    actor: req.user?.name || 'Agency Admin',
    summary: `Removed employee "${target.name}" (${target.email})`,
    timestamp: new Date().toISOString(),
  });
  saveDatabase();
  res.json({ deleted: true, employeeId: target.id });
});

router.patch('/agency/employees/:id', authenticate, requireRole('Agency Admin', 'Admin'), (req: AuthedRequest, res) => {
  if (
    req.body.assignedMobileNumber !== undefined ||
    req.body.assignedCallingNumber !== undefined ||
    req.body.assigned_calling_number !== undefined ||
    req.body.role !== undefined ||
    req.body.agencyId !== undefined
  ) {
    res.status(403).json({
      error: 'Forbidden: Only Platform Super Admin can modify roles, agency assignment, or Softphone calling numbers.',
    });
    return;
  }

  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;
  const target = mockDb.users.find((u) => u.id === req.params.id);

  if (!target || target.role === 'Super Admin' || !scopedAgencyId || target.agencyId !== scopedAgencyId) {
    res.status(403).json({ error: 'Forbidden: Employee not found within your agency.' });
    return;
  }

  if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
    target.name = sanitizeString(req.body.name);
  }
  if (req.body.personalMobile !== undefined) {
    const raw = String(req.body.personalMobile || '').trim();
    target.personalMobile = raw ? sanitizeString(raw) : undefined;
  }
  if (req.body.address !== undefined) {
    const raw = String(req.body.address || '').trim();
    target.address = raw ? sanitizeString(raw) : undefined;
  }
  if (typeof req.body.team === 'string' && req.body.team.trim().length >= 1) {
    target.team = sanitizeString(req.body.team);
  }
  if (typeof req.body.active === 'boolean') {
    target.active = req.body.active;
  }
  if (typeof req.body.canUploadAndDelete === 'boolean') {
    target.canUploadAndDelete = req.body.canUploadAndDelete;
  }
  target.updatedAt = new Date().toISOString();
  saveDatabase();

  const { passwordHash: _, ...safe } = target;
  const activeDid = mockDb.assignedNumbers.find(
    (n) => n.assignedUserId === target.id && n.status === 'active',
  );
  res.json({
    employee: {
      ...safe,
      assignedCallingNumber: activeDid?.phoneNumber || null,
    },
  });
});

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  role: z.enum(['Super Admin', 'Agency Admin', 'Employee', 'Admin', 'Manager', 'Agent', 'FOS']),
  agencyId: z.string().nullable().optional(),
  team: z.string().min(2),
  personalMobile: z.string().optional(),
  address: z.string().optional(),
  assignedMobileNumber: z.string().optional(),
  password: z.string().optional(),
});

function syncUserAssignedNumber(
  userId: string,
  agencyId: string | null,
  nextPhone: string | undefined,
  actorId: string,
): { ok: true } | { ok: false; error: string; status: number } {
  const user = mockDb.users.find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'User not found', status: 404 };
  const now = new Date().toISOString();

  // Clear existing assignment for this user if changing or removing
  const currentAssigned = mockDb.assignedNumbers.find(
    (n) => n.assignedUserId === userId && (!agencyId || n.agencyId === agencyId),
  );
  if (!nextPhone) {
    if (currentAssigned) {
      currentAssigned.assignedUserId = null;
      currentAssigned.status = 'unassigned';
      currentAssigned.assignedBy = actorId;
      currentAssigned.updatedAt = now;
    }
    user.assignedMobileNumber = undefined;
    return { ok: true };
  }

  const norm = normalizeToE164(nextPhone);
  if (!norm) {
    return { ok: false, error: 'Invalid assigned mobile number (use 10-digit or E.164 format)', status: 400 };
  }
  if (!agencyId) {
    user.assignedMobileNumber = norm;
    return { ok: true };
  }

  if (currentAssigned) {
    currentAssigned.phoneNumber = norm;
    currentAssigned.status = 'active';
    currentAssigned.assignedBy = actorId;
    currentAssigned.updatedAt = now;
  } else {
    mockDb.assignedNumbers.push({
      id: `num-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      phoneNumber: norm,
      agencyId,
      assignedUserId: userId,
      status: 'active',
      assignedBy: actorId,
      createdAt: now,
      updatedAt: now,
    });
  }
  user.assignedMobileNumber = norm;
  return { ok: true };
}

router.post('/admin/users', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid user details' });
    return;
  }
  const exists = mockDb.users.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
  if (exists) {
    res.status(409).json({ error: 'Email already exists' });
    return;
  }

  const isSuper = parsed.data.role === 'Super Admin';
  const targetAgencyId = isSuper ? null : (parsed.data.agencyId || null);

  if (!isSuper) {
    if (!targetAgencyId) {
      res.status(400).json({ error: 'agency_id is required for Agency Admin and Employee accounts' });
      return;
    }
    const agency = mockDb.agencies.find((a) => a.id === targetAgencyId);
    if (!agency) {
      res.status(404).json({ error: 'Target agency not found' });
      return;
    }
    if (parsed.data.role !== 'Agency Admin' && parsed.data.role !== 'Admin') {
      const currentSeats = countEmployeeSeatsUsed(agency.id);
      if (currentSeats >= agency.maxSeats) {
        res.status(409).json({
          error: `Agency seat limit (${agency.maxSeats}) reached for ${agency.agencyName}. Increase max_seats first.`,
        });
        return;
      }
    }
  }

  let assignedMobileNumber: string | undefined;
  if (parsed.data.assignedMobileNumber && parsed.data.assignedMobileNumber.trim()) {
    const norm = normalizeToE164(parsed.data.assignedMobileNumber);
    if (!norm) {
      res.status(400).json({ error: 'Invalid assigned mobile number (use 10-digit or E.164 format)' });
      return;
    }
    const ownErr = await assertVobizOwnership(norm);
    if (ownErr) {
      res.status(400).json({ error: ownErr });
      return;
    }
    assignedMobileNumber = norm;
  } else if (targetAgencyId) {
    const targetAgency = mockDb.agencies.find((a) => a.id === targetAgencyId);
    if (targetAgency?.defaultDid) {
      assignedMobileNumber = targetAgency.defaultDid;
    }
  }

  let passwordHash = mockDb.users[0].passwordHash;
  if (parsed.data.password && parsed.data.password.length > 0) {
    const policyErr = validatePasswordPolicy(parsed.data.password);
    if (policyErr) {
      res.status(400).json({ error: policyErr });
      return;
    }
    passwordHash = bcrypt.hashSync(parsed.data.password, 12);
  }

  const initials = parsed.data.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  const now = new Date().toISOString();
  const newUser = {
    id: `usr-${Date.now()}`,
    agencyId: targetAgencyId,
    name: sanitizeString(parsed.data.name),
    email: sanitizeString(parsed.data.email),
    passwordHash,
    role: parsed.data.role,
    status: 'Available' as const,
    appearance: 'light' as const,
    team: sanitizeString(parsed.data.team),
    personalMobile: parsed.data.personalMobile ? sanitizeString(parsed.data.personalMobile) : undefined,
    address: parsed.data.address ? sanitizeString(parsed.data.address) : undefined,
    assignedMobileNumber,
    avatarInitials: initials,
    active: true,
    lastLogin: now,
    credentialsUpdatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  mockDb.users.push(newUser);
  if (assignedMobileNumber && targetAgencyId) {
    syncUserAssignedNumber(newUser.id, targetAgencyId, assignedMobileNumber, req.user?.sub || 'usr-0');
  }
  recordCredentialAudit({
    req,
    targetUserId: newUser.id,
    agencyId: targetAgencyId,
    actionType: 'admin_created',
    newEmail: newUser.email,
  });
  saveDatabase();
  const { passwordHash: _, ...safe } = newUser;
  res.status(201).json({ user: safe });
});

router.patch('/admin/users/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const user = mockDb.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
    user.name = sanitizeString(req.body.name);
  }
  if (typeof req.body.active === 'boolean') user.active = req.body.active;
  if (
    req.body.role &&
    ['Super Admin', 'Agency Admin', 'Employee', 'Admin', 'Manager', 'Agent', 'FOS'].includes(req.body.role)
  ) {
    user.role = req.body.role;
    if (user.role === 'Super Admin') {
      user.agencyId = null;
    }
  }
  if (req.body.agencyId !== undefined && user.role !== 'Super Admin') {
    const nextAgency = mockDb.agencies.find((a) => a.id === req.body.agencyId);
    if (!nextAgency) {
      res.status(404).json({ error: 'Target agency not found' });
      return;
    }
    user.agencyId = nextAgency.id;
  }
  if (typeof req.body.team === 'string') user.team = sanitizeString(req.body.team);
  if (req.body.personalMobile !== undefined) {
    user.personalMobile = sanitizeString(req.body.personalMobile) || undefined;
  }
  if (req.body.address !== undefined) {
    user.address = sanitizeString(req.body.address) || undefined;
  }
  if (req.body.assignedMobileNumber !== undefined) {
    const raw = String(req.body.assignedMobileNumber || '').trim();
    const syncRes = syncUserAssignedNumber(user.id, user.agencyId, raw || undefined, req.user?.sub || 'usr-0');
    if (!syncRes.ok) {
      res.status(syncRes.status).json({ error: syncRes.error });
      return;
    }
  }
  user.updatedAt = new Date().toISOString();
  saveDatabase();
  const { passwordHash: _, ...safe } = user;
  res.json({ user: safe });
});

router.delete('/admin/users/:id', authenticate, requireRole('Super Admin'), (req, res) => {
  const idx = mockDb.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (mockDb.users[idx].email === 'superadmin@demo.com') {
    res.status(400).json({ error: 'Cannot delete primary Super Admin account' });
    return;
  }
  const removedId = mockDb.users[idx].id;
  for (const num of mockDb.assignedNumbers) {
    if (num.assignedUserId === removedId) {
      num.assignedUserId = null;
      num.status = 'unassigned';
      num.updatedAt = new Date().toISOString();
    }
  }
  mockDb.users.splice(idx, 1);
  saveDatabase();
  res.json({ deleted: true });
});

// ── Assigned Numbers Pool CRUD (Super Admin exclusive for mutations; Agency Admin & Employee read-only scoped) ──
router.get('/admin/assigned-numbers', authenticate, (req: AuthedRequest, res) => {
  const isSuper = isSuperAdminRole(req.user?.role);
  const currentUser = mockDb.users.find((u) => u.id === req.user?.sub);
  const scopedAgencyId = currentUser?.agencyId ?? req.user?.agencyId ?? null;
  const filterAgencyId = sanitizeString(req.query.agencyId);

  let items = mockDb.assignedNumbers;
  if (isSuper) {
    if (filterAgencyId && filterAgencyId !== 'all') {
      items = items.filter((n) => n.agencyId === filterAgencyId);
    }
  } else if (req.user?.role === 'Agency Admin' || req.user?.role === 'Admin' || req.user?.role === 'Manager') {
    items = items.filter((n) => n.agencyId === scopedAgencyId);
  } else {
    items = items.filter((n) => n.assignedUserId === req.user?.sub);
  }

  res.json({ assignedNumbers: items });
});

const createAssignedNumberSchema = z.object({
  phoneNumber: z.string().min(8),
  agencyId: z.string().min(1),
  assignedUserId: z.string().nullable().optional(),
});

router.post('/admin/assigned-numbers', authenticate, requireRole('Super Admin'), async (req: AuthedRequest, res) => {
  const parsed = createAssignedNumberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid assigned number details' });
    return;
  }
  const norm = normalizeToE164(parsed.data.phoneNumber);
  if (!norm) {
    res.status(400).json({ error: 'Invalid phone number (use 10-digit or E.164 format)' });
    return;
  }
  const ownErr = await assertVobizOwnership(norm);
  if (ownErr) {
    res.status(400).json({ error: ownErr });
    return;
  }
  const agency = mockDb.agencies.find((a) => a.id === parsed.data.agencyId);
  if (!agency) {
    res.status(404).json({ error: 'Agency not found' });
    return;
  }

  const assignedUserId: string | null = parsed.data.assignedUserId || null;
  if (assignedUserId) {
    const targetUser = mockDb.users.find((u) => u.id === assignedUserId);
    if (!targetUser || targetUser.agencyId !== agency.id) {
      res.status(400).json({ error: 'Assigned user must belong to the same agency' });
      return;
    }
    targetUser.assignedMobileNumber = norm;
    targetUser.updatedAt = new Date().toISOString();
  }

  const now = new Date().toISOString();
  const record = {
    id: `num-${Date.now()}`,
    phoneNumber: norm,
    agencyId: agency.id,
    assignedUserId,
    status: (assignedUserId ? 'active' : 'unassigned') as 'active' | 'unassigned' | 'released',
    assignedBy: req.user?.sub || 'usr-0',
    createdAt: now,
    updatedAt: now,
  };
  mockDb.assignedNumbers.push(record);
  saveDatabase();
  res.status(201).json({ assignedNumber: record });
});

router.patch('/admin/assigned-numbers/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const record = mockDb.assignedNumbers.find((n) => n.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Assigned number not found' });
    return;
  }
  const now = new Date().toISOString();

  if (req.body.assignedUserId !== undefined) {
    const nextUserId = req.body.assignedUserId ? String(req.body.assignedUserId) : null;
    if (record.assignedUserId && record.assignedUserId !== nextUserId) {
      const prevUser = mockDb.users.find((u) => u.id === record.assignedUserId);
      if (prevUser) {
        prevUser.assignedMobileNumber = undefined;
        prevUser.updatedAt = now;
      }
    }
    if (nextUserId) {
      const nextUser = mockDb.users.find((u) => u.id === nextUserId);
      if (!nextUser || nextUser.agencyId !== record.agencyId) {
        res.status(400).json({ error: 'Assigned user must belong to the same agency' });
        return;
      }
      record.assignedUserId = nextUserId;
      record.status = 'active';
      nextUser.assignedMobileNumber = record.phoneNumber;
      nextUser.updatedAt = now;
    } else {
      record.assignedUserId = null;
      record.status = req.body.status === 'released' ? 'released' : 'unassigned';
    }
  } else if (req.body.status === 'active' || req.body.status === 'unassigned' || req.body.status === 'released') {
    record.status = req.body.status;
    if (record.status !== 'active' && record.assignedUserId) {
      const prevUser = mockDb.users.find((u) => u.id === record.assignedUserId);
      if (prevUser) {
        prevUser.assignedMobileNumber = undefined;
        prevUser.updatedAt = now;
      }
      record.assignedUserId = null;
    }
  }

  record.assignedBy = req.user?.sub || record.assignedBy;
  record.updatedAt = now;
  saveDatabase();
  res.json({ assignedNumber: record });
});

router.delete('/admin/assigned-numbers/:id', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
  const idx = mockDb.assignedNumbers.findIndex((n) => n.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Assigned number not found' });
    return;
  }
  const removed = mockDb.assignedNumbers[idx];
  if (removed.assignedUserId) {
    const prevUser = mockDb.users.find((u) => u.id === removed.assignedUserId);
    if (prevUser) {
      prevUser.assignedMobileNumber = undefined;
      prevUser.updatedAt = new Date().toISOString();
    }
  }
  mockDb.assignedNumbers.splice(idx, 1);
  saveDatabase();
  res.json({ deleted: true });
});

// Generic module items
router.get('/modules/:moduleName', authenticate, (req, res) => {
  const key = sanitizeString(req.params.moduleName);
  const items = mockDb.modules[key];
  if (!items) {
    res.status(404).json({ error: 'Module not found' });
    return;
  }
  res.json({ items });
});

router.post('/modules/:moduleName', authenticate, (req, res) => {
  const key = sanitizeString(req.params.moduleName);
  const items = mockDb.modules[key];
  if (!items) {
    res.status(404).json({ error: 'Module not found' });
    return;
  }
  const schema = z.object({
    name: z.string().trim().min(1),
    category: z.string().trim().min(1).default('Operations'),
    owner: z.string().trim().min(1).default('Super Admin'),
    metricLabel: z.string().default('Target'),
    metricValue: z.string().default('100%'),
    description: z.string().trim().optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid module item payload' });
    return;
  }
  const newItem = {
    id: `${key}-${Date.now()}`,
    name: sanitizeString(parsed.data.name),
    category: sanitizeString(parsed.data.category),
    status: 'Active' as const,
    owner: sanitizeString(parsed.data.owner),
    metricLabel: sanitizeString(parsed.data.metricLabel),
    metricValue: sanitizeString(parsed.data.metricValue),
    updatedAt: new Date().toISOString().slice(0, 10),
    description: sanitizeString(parsed.data.description),
  };
  items.unshift(newItem);
  saveDatabase();
  res.status(201).json({ item: newItem });
});

router.patch('/modules/:moduleName/:id', authenticate, (req, res) => {
  const key = sanitizeString(req.params.moduleName);
  const items = mockDb.modules[key];
  if (!items) {
    res.status(404).json({ error: 'Module not found' });
    return;
  }
  const item = items.find((i) => i.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  if (req.body.status && ['Active', 'Paused', 'Draft', 'Completed'].includes(req.body.status)) {
    item.status = req.body.status;
    item.updatedAt = new Date().toISOString().slice(0, 10);
    saveDatabase();
  }
  res.json({ item });
});

router.get('/admin/db-backup', authenticate, requireRole('Super Admin'), (_req, res) => {
  res.json({
    dbFilePath: DB_FILE_PATH,
    snapshot: snapshotDatabase(),
  });
});

router.post('/admin/db-restore', authenticate, requireRole('Super Admin'), (req, res) => {
  const snap = req.body?.snapshot as PersistedDatabase | undefined;
  if (!snap || !snap.preserved || !snap.business) {
    res.status(400).json({ error: 'Invalid backup snapshot payload' });
    return;
  }
  applySnapshotToMemory(snap);
  saveDatabase(snap);
  res.json({ ok: true, accounts: mockDb.accounts.length, portfolios: mockDb.portfolios.length });
});

export default router;
