import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { telephonyStore } from '../telephony/store.ts';
import { canAccessCallRecord } from '../telephony/access.ts';
import { normalizeToE164 } from '../telephony/phone.ts';
import { authenticate, AuthedRequest, requireRole, sanitizeString } from '../middleware/auth.ts';
import { isSimulatorEnabled, setSimulatorEnabled } from '../socket/realtime.ts';

const router = Router();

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
router.get('/field-work', authenticate, (_req, res) => {
  res.json({ officers: mockDb.fos });
});

router.get('/field-work/:id', authenticate, (req, res) => {
  const idOrName = sanitizeString(req.params.id);
  const officer = mockDb.fos.find((f) => f.id === idOrName || f.name === idOrName);
  if (!officer) {
    res.status(404).json({ error: 'FOS officer not found' });
    return;
  }
  const assignedAccounts = mockDb.accounts.filter((a) => a.fosId === officer.id);
  const recentActivity = mockDb.history.filter((h) => h.actor === officer.name).slice(0, 15);
  res.json({ officer, assignedAccounts, recentActivity });
});

// Topbar interactive panels
router.get('/topbar/panels', authenticate, (_req, res) => {
  res.json({
    notifications: mockDb.notifications,
    activeCalls: mockDb.activeCalls,
    devices: mockDb.devices,
    screenShares: mockDb.screenShares,
    badgeCounts: mockDb.getBadgeCounts(),
  });
});

router.patch('/topbar/notifications/:id/read', authenticate, (req, res) => {
  const item = mockDb.notifications.find((n) => n.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  item.read = true;
  res.json({ notifications: mockDb.notifications, badgeCounts: mockDb.getBadgeCounts() });
});

router.post('/topbar/notifications/read-all', authenticate, (_req, res) => {
  mockDb.notifications.forEach((n) => {
    n.read = true;
  });
  res.json({ notifications: mockDb.notifications, badgeCounts: mockDb.getBadgeCounts() });
});

// Tasks
router.get('/tasks', authenticate, (_req, res) => {
  res.json({ tasks: mockDb.tasks });
});

const createTaskSchema = z.object({
  title: z.string().min(3),
  description: z.string().default(''),
  priority: z.enum(['Low', 'Medium', 'High', 'Urgent']).default('Medium'),
  assignee: z.string().min(2),
  accountNumber: z.string().default('AC-20260001'),
  dueDate: z.string().default(() => new Date().toISOString().slice(0, 10)),
});

router.post('/tasks', authenticate, (req, res) => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid task payload' });
    return;
  }
  const newTask = {
    id: `tsk-${Date.now()}`,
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
  res.json({ task });
});

router.delete('/tasks/:id', authenticate, (req, res) => {
  const idx = mockDb.tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Task not found' });
    return;
  }
  mockDb.tasks.splice(idx, 1);
  res.json({ deleted: true });
});

// Payments
router.get('/payments', authenticate, (_req, res) => {
  const collectionVsTarget = [
    { label: 'Week 1', collected: 18.4, target: 22.0 },
    { label: 'Week 2', collected: 24.1, target: 24.0 },
    { label: 'Week 3', collected: 21.8, target: 25.0 },
    { label: 'Week 4', collected: 29.6, target: 28.0 },
    { label: 'Week 5', collected: 32.2, target: 30.0 },
  ];
  res.json({ payments: mockDb.payments, collectionVsTarget });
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
      .map((c) => ({
        callUuid: c.callUuid,
        startedAt: c.startedAt.slice(0, 19).replace('T', ' '),
        direction: c.direction,
        accountNumber: c.accountNumber || 'N/A',
        customerName: c.customerName || c.maskedTo,
        agentName: c.agentName,
        status: c.status,
        durationSec: c.durationSec,
        disposition: c.disposition || 'PENDING',
        remarks: c.wrapUpNotes || 'Pending remark',
        recording: c.recordingReady ? 'Recorded' : 'Pending',
      }));
    res.json({ type, rows: telephonyRows });
    return;
  }
  if (type === 'agent-performance') {
    res.json({ type, rows: mockDb.agents });
    return;
  }
  if (type === 'payments') {
    res.json({
      type,
      rows: mockDb.payments.filter((p) => !p.paidAt || p.paidAt >= cutoffIso.slice(0, 10)),
    });
    return;
  }
  res.json({ type, rows: mockDb.accounts.slice(0, 60) });
});

// History
router.get('/history', authenticate, (req, res) => {
  const search = sanitizeString(req.query.search).toLowerCase();
  const type = sanitizeString(req.query.type);
  const items = mockDb.history.filter((h) => {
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

// Admin users CRUD (Super Admin exclusive for create/edit/delete & mobile number assignment)
router.get('/admin/users', authenticate, requireRole('Super Admin', 'Admin', 'Manager'), (_req, res) => {
  res.json({
    users: mockDb.users.map(({ passwordHash: _, ...safe }) => safe),
  });
});

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  role: z.enum(['Super Admin', 'Admin', 'Manager', 'Agent', 'FOS']),
  team: z.string().min(2),
  assignedMobileNumber: z.string().optional(),
});

router.post('/admin/users', authenticate, requireRole('Super Admin'), (req, res) => {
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
  let assignedMobileNumber: string | undefined;
  if (parsed.data.assignedMobileNumber && parsed.data.assignedMobileNumber.trim()) {
    const norm = normalizeToE164(parsed.data.assignedMobileNumber);
    if (!norm) {
      res.status(400).json({ error: 'Invalid assigned mobile number (use 10-digit or E.164 format)' });
      return;
    }
    assignedMobileNumber = norm;
  }

  const initials = parsed.data.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  const newUser = {
    id: `usr-${Date.now()}`,
    name: sanitizeString(parsed.data.name),
    email: sanitizeString(parsed.data.email),
    passwordHash: mockDb.users[0].passwordHash,
    role: parsed.data.role,
    status: 'Available' as const,
    appearance: 'light' as const,
    team: sanitizeString(parsed.data.team),
    assignedMobileNumber,
    avatarInitials: initials,
    active: true,
    lastLogin: new Date().toISOString(),
  };
  mockDb.users.push(newUser);
  saveDatabase();
  const { passwordHash: _, ...safe } = newUser;
  res.status(201).json({ user: safe });
});

router.patch('/admin/users/:id', authenticate, requireRole('Super Admin'), (req, res) => {
  const user = mockDb.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
    user.name = sanitizeString(req.body.name);
  }
  if (typeof req.body.active === 'boolean') user.active = req.body.active;
  if (req.body.role && ['Super Admin', 'Admin', 'Manager', 'Agent', 'FOS'].includes(req.body.role)) {
    user.role = req.body.role;
  }
  if (typeof req.body.team === 'string') user.team = sanitizeString(req.body.team);
  if (req.body.assignedMobileNumber !== undefined) {
    const raw = String(req.body.assignedMobileNumber || '').trim();
    if (!raw) {
      user.assignedMobileNumber = undefined;
    } else {
      const norm = normalizeToE164(raw);
      if (!norm) {
        res.status(400).json({ error: 'Invalid assigned mobile number (use 10-digit or E.164 format)' });
        return;
      }
      user.assignedMobileNumber = norm;
    }
  }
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
  mockDb.users.splice(idx, 1);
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
    name: z.string().min(3),
    category: z.string().min(2),
    owner: z.string().min(2),
    metricLabel: z.string().default('Target'),
    metricValue: z.string().default('100%'),
    description: z.string().min(4),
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
  }
  res.json({ item });
});

export default router;
