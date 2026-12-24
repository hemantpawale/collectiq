import crypto from 'crypto';
import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireActiveSubscription, requireRole, sanitizeString } from '../middleware/auth.ts';
import { getActorContext, isAccountAssignedToEmployee } from '../services/rbacPolicy.ts';
import { normalizeToE164 } from '../telephony/phone.ts';
import { TelephonyProvider } from '../telephony/provider.ts';
import { runPreCallChecks } from '../telephony/routing.ts';
import { telephonyStore } from '../telephony/store.ts';
import { resolveVoiceRouteAndIdentity } from '../telephony/voiceRoutingService.ts';
import { applyDataVisibilityToAccount, resolveFieldVisibility } from '../utils/dataVisibility.ts';
import { AgencySettingsConfig, AutoDialQueue, AutoDialQueueItem, ScreenShareSession } from '../types.ts';

export function getOrDefaultAgencySettings(agencyId: string): AgencySettingsConfig {
  const existing = mockDb.agencySettings.find((s) => s.agencyId === agencyId);
  if (existing) return existing;
  return {
    agencyId,
    timezone: 'Asia/Kolkata',
    requireNotesOnFeedback: true,
    defaultMasking: {
      accountNumber: 'mask',
      mobile: 'mask',
      email: 'mask',
    },
    importDuplicatePolicy: 'skip',
    autoDialDelaySec: 3,
    callbackAdvanceReminderMinutes: 15,
    exportMaxSyncRows: 10000,
    updatedAt: new Date().toISOString(),
    updatedBy: 'system',
  };
}

export function createAutoDialAndRemindersRouter(
  provider: TelephonyProvider,
  io: SocketIOServer,
): Router {
  const router = Router();

  // ── QUICK DIAL (supports opaque accountId when mobile is masked) ─────────
  router.post('/smart-ob/quick-dial', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const accountId = sanitizeString(req.body.accountId);
    const rawTo = sanitizeString(req.body.to);

    let targetPhone = rawTo;
    const account = accountId
      ? mockDb.accounts.find((a) => a.id === accountId || a.accountNumber === accountId)
      : undefined;

    if (account) {
      if (actor.agencyId && (account.agencyId || 'ag-1') !== actor.agencyId) {
        res.status(403).json({ error: 'Cross-agency account dialing denied' });
        return;
      }
      if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(account, actor.userId, actor.userName)) {
        res.status(403).json({ error: 'Account is not assigned to you' });
        return;
      }
      targetPhone = account.phone;
    } else if (rawTo) {
      const mobileVis = resolveFieldVisibility('mobile', actor.role);
      if (actor.canonicalRole === 'EMPLOYEE' && mobileVis !== 'show') {
        res.status(403).json({
          error: 'Direct phone entry is disabled while mobile masking is active. Select an account to dial via opaque ID.',
        });
        return;
      }
    }

    if (!targetPhone) {
      res.status(400).json({ error: 'Provide accountId or permitted phone number' });
      return;
    }

    const user = mockDb.users.find((u) => u.id === actor.userId);
    const assignedDid = mockDb.assignedNumbers.find(
      (n) => n.assignedUserId === actor.userId && n.agencyId === user?.agencyId && n.status === 'active',
    );
    const callerId = assignedDid?.phoneNumber
      ? normalizeToE164(assignedDid.phoneNumber)
      : normalizeToE164(String(req.body.from || process.env.VOBIZ_CALLER_ID || '+918064272029'));

    if (!callerId) {
      res.status(400).json({ error: 'No active caller ID assigned' });
      return;
    }

    const check = runPreCallChecks({
      phone: targetPhone,
      from: callerId,
      accountId: account?.id,
      agentId: actor.userId,
      agentName: actor.userName,
      userRole: actor.role,
      agentStatus: user?.status || 'Available',
      sipRegistered: true,
      micGranted: true,
    });
    if (!check.allowed || !check.e164) {
      res.status(400).json({ error: check.reason || 'Pre-call check failed', code: check.code });
      return;
    }

    const routeDecision = resolveVoiceRouteAndIdentity({
      agencyId: actor.agencyId,
      requestedCallerId: callerId,
      callPurpose: 'collections',
      isSuperAdmin: actor.canonicalRole === 'SUPER_ADMIN',
    });
    if (!routeDecision.allowed) {
      res.status(403).json({ error: routeDecision.reason, code: routeDecision.code });
      return;
    }

    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';
    const record = await provider.placeCall({
      from: callerId,
      to: check.e164,
      answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=smart_ob`,
      hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=smart_ob`,
      accountId: account?.id,
      accountNumber: account?.accountNumber,
      customerName: account?.customerName,
      overdueAmount: account?.overdueAmount,
      agentId: actor.userId,
      agentName: actor.userName,
      campaign: account?.campaign,
    });
    record.agencyId = actor.agencyId;
    record.userId = actor.userId;
    // Mask destination in response when mobile masking applies
    const maskedPhone = applyDataVisibilityToAccount(account || ({ phone: check.e164 } as never), actor.role).phone;
    const safeRecord = {
      ...record,
      to: actor.canonicalRole === 'EMPLOYEE' && resolveFieldVisibility('mobile', actor.role, account?.portfolioId) !== 'show'
        ? maskedPhone
        : record.to,
    };
    saveDatabase();
    res.status(201).json({ call: safeRecord });
  });

  // ── DURABLE AUTO DIAL QUEUE ──────────────────────────────────────────────
  function evaluateEligibility(accountIds: string[], actor: ReturnType<typeof getActorContext>) {
    const eligible: AutoDialQueueItem[] = [];
    const excluded: Array<{ accountId: string; accountNumber: string; reason: string }> = [];
    const seenAccounts = new Set<string>();

    accountIds.forEach((id) => {
      const acc = mockDb.accounts.find((a) => a.id === id || a.accountNumber === id);
      if (!acc) {
        excluded.push({ accountId: id, accountNumber: id, reason: 'Account not found' });
        return;
      }
      if (actor.agencyId && (acc.agencyId || 'ag-1') !== actor.agencyId) {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'Cross-agency excluded' });
        return;
      }
      if (seenAccounts.has(acc.accountNumber)) {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'Duplicate in selection' });
        return;
      }
      seenAccounts.add(acc.accountNumber);

      if (acc.status === 'Settled' || (acc.overdueAmount || 0) <= 0 || acc.disposition === 'PAID') {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'Account already paid/settled' });
        return;
      }
      if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(acc, actor.userId, actor.userName)) {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'Not assigned to employee' });
        return;
      }
      const e164 = normalizeToE164(acc.phone);
      if (!e164) {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'Invalid phone number' });
        return;
      }
      if (telephonyStore.compliance.enforceDnd && telephonyStore.dndList.has(e164)) {
        excluded.push({ accountId: acc.id, accountNumber: acc.accountNumber, reason: 'DND restricted' });
        return;
      }

      eligible.push({
        id: `adi-${crypto.randomUUID()}`,
        attemptKey: `adk-${actor.userId}-${acc.id}-${Date.now()}-${eligible.length}`,
        order: eligible.length + 1,
        accountId: acc.id,
        accountNumber: acc.accountNumber,
        customerName: acc.customerName,
        status: 'pending',
      });
    });

    return { eligible, excluded };
  }

  router.get('/smart-ob/auto-dial/active', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const queue = mockDb.autoDialQueues.find(
      (q) => q.employeeId === actor.userId && (q.status === 'running' || q.status === 'paused'),
    ) || null;
    res.json({ queue });
  });

  router.post('/smart-ob/auto-dial/preview', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const accountIds = Array.isArray(req.body.accountIds) ? (req.body.accountIds as string[]) : [];
    const { eligible, excluded } = evaluateEligibility(accountIds, actor);
    res.json({ eligible, excluded });
  });

  async function dispatchQueueItem(
    queue: AutoDialQueue,
    item: AutoDialQueueItem,
    actor: ReturnType<typeof getActorContext>,
  ): Promise<{ ok: boolean; error?: string; callUuid?: string }> {
    // Idempotency guard: never dial the same attemptKey twice
    const existingCall = telephonyStore.calls.find((c) => c.idempotencyKey === item.attemptKey);
    if (existingCall) {
      item.callUuid = existingCall.callUuid;
      item.providerCallId = existingCall.providerCallId;
      return { ok: true, callUuid: existingCall.callUuid };
    }

    const acc = mockDb.accounts.find((a) => a.id === item.accountId);
    if (!acc || acc.status === 'Settled' || (acc.overdueAmount || 0) <= 0) {
      item.status = 'skipped';
      item.skipReason = 'Paid or closed before dispatch';
      return { ok: false, error: item.skipReason };
    }
    if (actor.canonicalRole === 'EMPLOYEE' && !isAccountAssignedToEmployee(acc, actor.userId, actor.userName)) {
      item.status = 'skipped';
      item.skipReason = 'Reassigned before dispatch';
      return { ok: false, error: item.skipReason };
    }

    const user = mockDb.users.find((u) => u.id === actor.userId);
    const assignedDid = mockDb.assignedNumbers.find(
      (n) => n.assignedUserId === actor.userId && n.agencyId === user?.agencyId && n.status === 'active',
    );
    const callerId = assignedDid?.phoneNumber
      ? normalizeToE164(assignedDid.phoneNumber)
      : normalizeToE164(process.env.VOBIZ_CALLER_ID || '+918064272029');
    const dest = normalizeToE164(acc.phone);
    if (!callerId || !dest) {
      item.status = 'failed';
      item.skipReason = 'Missing caller ID or invalid destination';
      return { ok: false, error: item.skipReason };
    }

    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';

    try {
      const record = await provider.placeCall({
        from: callerId,
        to: dest,
        answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=auto_dial`,
        hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=auto_dial`,
        accountId: acc.id,
        accountNumber: acc.accountNumber,
        customerName: acc.customerName,
        overdueAmount: acc.overdueAmount,
        agentId: actor.userId,
        agentName: actor.userName,
        campaign: acc.campaign,
      });
      record.agencyId = actor.agencyId;
      record.userId = actor.userId;
      record.idempotencyKey = item.attemptKey;
      item.status = 'dialing';
      item.callUuid = record.callUuid;
      item.providerCallId = record.providerCallId || record.vobizCallUuid || record.callUuid;
      item.startedAt = new Date().toISOString();
      return { ok: true, callUuid: record.callUuid };
    } catch (err) {
      // Never blindly redial on timeout/provider uncertainty: pause queue
      item.status = 'failed';
      item.skipReason = err instanceof Error ? err.message : 'Provider timeout';
      item.endedAt = new Date().toISOString();
      queue.status = 'paused';
      return { ok: false, error: item.skipReason };
    }
  }

  router.post('/smart-ob/auto-dial/start', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const activeExisting = mockDb.autoDialQueues.find(
      (q) => q.employeeId === actor.userId && q.status === 'running',
    );
    if (activeExisting) {
      res.status(409).json({ error: 'An Auto Dial queue is already running for this employee.', queue: activeExisting });
      return;
    }

    const accountIds = Array.isArray(req.body.accountIds) ? (req.body.accountIds as string[]) : [];
    const { eligible } = evaluateEligibility(accountIds, actor);
    if (eligible.length === 0) {
      res.status(400).json({ error: 'No eligible accounts in selection for Auto Dial.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const queue: AutoDialQueue = {
      id: `adq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      agencyId: actor.agencyId || 'ag-1',
      employeeId: actor.userId,
      employeeName: actor.userName,
      campaign: sanitizeString(req.body.campaign || ''),
      portfolioId: sanitizeString(req.body.portfolioId || '') || null,
      status: 'running',
      currentIndex: 0,
      items: eligible,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    mockDb.autoDialQueues.unshift(queue);

    await dispatchQueueItem(queue, queue.items[0], actor);
    saveDatabase();
    res.status(201).json({ queue });
  });

  router.post('/smart-ob/auto-dial/:id/next', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const queue = mockDb.autoDialQueues.find((q) => q.id === req.params.id);
    if (!queue || queue.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Auto Dial queue not found' });
      return;
    }

    const currentItem = queue.items[queue.currentIndex];
    if (currentItem) {
      const outcome = sanitizeString(req.body.outcome || 'completed') as AutoDialQueueItem['status'];
      if (['completed', 'busy', 'failed', 'no_answer', 'skipped'].includes(outcome)) {
        currentItem.status = outcome;
      } else {
        currentItem.status = 'completed';
      }
      if (req.body.disposition) currentItem.disposition = sanitizeString(req.body.disposition);
      currentItem.endedAt = new Date().toISOString();
    }

    if (queue.status === 'stopped') {
      saveDatabase();
      res.json({ queue, stopped: true });
      return;
    }

    if (queue.status === 'paused') {
      saveDatabase();
      res.json({ queue, paused: true });
      return;
    }

    const nextIdx = queue.items.findIndex((it, idx) => idx > queue.currentIndex && it.status === 'pending');
    if (nextIdx === -1) {
      queue.status = 'completed';
      queue.updatedAt = new Date().toISOString();
      saveDatabase();
      res.json({ queue, completed: true });
      return;
    }

    queue.currentIndex = nextIdx;
    queue.updatedAt = new Date().toISOString();
    await dispatchQueueItem(queue, queue.items[nextIdx], actor);
    saveDatabase();
    res.json({ queue });
  });

  router.post('/smart-ob/auto-dial/:id/break', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const queue = mockDb.autoDialQueues.find((q) => q.id === req.params.id);
    if (!queue || queue.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Auto Dial queue not found' });
      return;
    }
    if (queue.status === 'stopped' || queue.status === 'completed') {
      res.status(400).json({ error: `Cannot pause a ${queue.status} queue.` });
      return;
    }
    queue.status = 'paused';
    queue.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json({ queue });
  });

  router.post('/smart-ob/auto-dial/:id/resume', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const queue = mockDb.autoDialQueues.find((q) => q.id === req.params.id);
    if (!queue || queue.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Auto Dial queue not found' });
      return;
    }
    if (queue.status === 'stopped' || queue.status === 'completed') {
      res.status(400).json({ error: `Queue is ${queue.status} and cannot be resumed.` });
      return;
    }
    const nextIdx = queue.items.findIndex((it) => it.status === 'pending');
    if (nextIdx === -1) {
      queue.status = 'completed';
      queue.updatedAt = new Date().toISOString();
      saveDatabase();
      res.json({ queue });
      return;
    }
    queue.status = 'running';
    queue.currentIndex = nextIdx;
    queue.updatedAt = new Date().toISOString();
    await dispatchQueueItem(queue, queue.items[nextIdx], actor);
    saveDatabase();
    res.json({ queue });
  });

  router.post('/smart-ob/auto-dial/:id/stop', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const queue = mockDb.autoDialQueues.find((q) => q.id === req.params.id);
    if (!queue || queue.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Auto Dial queue not found' });
      return;
    }
    queue.status = 'stopped';
    for (const item of queue.items) {
      if (item.status === 'pending') {
        item.status = 'skipped';
        item.skipReason = 'Queue stopped by operator';
      }
    }
    queue.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json({ queue });
  });

  // ── EMPLOYEE-ONLY CALLBACK REMINDERS ─────────────────────────────────────
  router.get('/reminders/my', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const nowMs = req.query.nowIso ? Date.parse(String(req.query.nowIso)) : Date.now();
    const effectiveNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();

    const myReminders = mockDb.callbackReminders
      .filter((r) => r.employeeId === actor.userId && r.status !== 'cancelled' && r.status !== 'completed')
      .map((r) => {
        const dueMs = Date.parse(r.dueAt);
        const remindMs = Date.parse(r.remindAt);
        const snoozeMs = r.snoozedUntil ? Date.parse(r.snoozedUntil) : 0;
        let computedStatus = r.status;
        if (snoozeMs > effectiveNowMs) {
          computedStatus = 'snoozed';
        } else if (Number.isFinite(dueMs) && effectiveNowMs >= dueMs) {
          computedStatus = 'overdue';
        } else if (Number.isFinite(remindMs) && effectiveNowMs >= remindMs) {
          computedStatus = 'due';
        }
        return { ...r, status: computedStatus };
      });

    const unreadCount = myReminders.filter((r) => !r.readAt && (r.status === 'due' || r.status === 'overdue')).length;
    res.json({ reminders: myReminders, unreadCount });
  });

  router.patch('/reminders/:id/read', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const rem = mockDb.callbackReminders.find((r) => r.id === req.params.id);
    if (!rem || rem.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    rem.readAt = new Date().toISOString();
    saveDatabase();
    res.json({ reminder: rem });
  });

  router.post('/reminders/:id/snooze', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const rem = mockDb.callbackReminders.find((r) => r.id === req.params.id);
    if (!rem || rem.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    const minutes = Math.max(1, Math.min(240, Number(req.body.minutes || 15)));
    rem.snoozedUntil = new Date(Date.now() + minutes * 60_000).toISOString();
    rem.status = 'snoozed';
    saveDatabase();
    res.json({ reminder: rem });
  });

  router.post('/reminders/:id/reschedule', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const rem = mockDb.callbackReminders.find((r) => r.id === req.params.id);
    if (!rem || rem.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    const dueDate = sanitizeString(req.body.dueDate);
    const dueTime = sanitizeString(req.body.dueTime || '10:00');
    if (!dueDate) {
      res.status(400).json({ error: 'dueDate is required' });
      return;
    }
    const dueMs = Date.parse(`${dueDate}T${dueTime}:00+05:30`);
    rem.dueAt = Number.isFinite(dueMs) ? new Date(dueMs).toISOString() : rem.dueAt;
    rem.remindAt = Number.isFinite(dueMs) ? new Date(dueMs - 15 * 60_000).toISOString() : rem.remindAt;
    rem.snoozedUntil = null;
    rem.status = 'scheduled';
    const task = mockDb.followUpTasks.find((t) => t.id === rem.taskId);
    if (task) {
      task.dueDate = dueDate;
      task.dueTime = dueTime;
      task.status = 'Rescheduled';
      task.updatedAt = new Date().toISOString();
    }
    saveDatabase();
    res.json({ reminder: rem });
  });

  router.post('/reminders/:id/complete', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const rem = mockDb.callbackReminders.find((r) => r.id === req.params.id);
    if (!rem || rem.employeeId !== actor.userId) {
      res.status(404).json({ error: 'Reminder not found' });
      return;
    }
    const nowIso = new Date().toISOString();
    rem.status = 'completed';
    rem.completedAt = nowIso;
    const task = mockDb.followUpTasks.find((t) => t.id === rem.taskId);
    if (task) {
      task.status = 'Completed';
      task.updatedAt = nowIso;
    }
    saveDatabase();
    res.json({ reminder: rem });
  });

  // ── AGENCY SETTINGS ──────────────────────────────────────────────────────
  router.get('/settings/agency', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const agencyId = sanitizeString(req.query.agencyId) || actor.agencyId || 'ag-1';
    if (actor.agencyId && agencyId !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency settings access denied' });
      return;
    }
    res.json({ settings: getOrDefaultAgencySettings(agencyId) });
  });

  router.put(
    '/settings/agency',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const agencyId = actor.agencyId || sanitizeString(req.body.agencyId) || 'ag-1';
      if (actor.agencyId && agencyId !== actor.agencyId) {
        res.status(403).json({ error: 'Cross-agency settings update denied' });
        return;
      }
      const schema = z.object({
        timezone: z.string().min(2).max(60).optional(),
        requireNotesOnFeedback: z.boolean().optional(),
        defaultMasking: z
          .object({
            accountNumber: z.enum(['show', 'mask', 'hide']),
            mobile: z.enum(['show', 'mask', 'hide']),
            email: z.enum(['show', 'mask', 'hide']),
          })
          .optional(),
        importDuplicatePolicy: z.enum(['skip', 'update', 'reject']).optional(),
        autoDialDelaySec: z.number().int().min(0).max(60).optional(),
        callbackAdvanceReminderMinutes: z.number().int().min(1).max(120).optional(),
        exportMaxSyncRows: z.number().int().min(100).max(50000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid settings payload' });
        return;
      }
      const current = getOrDefaultAgencySettings(agencyId);
      const updated: AgencySettingsConfig = {
        ...current,
        ...parsed.data,
        agencyId,
        updatedAt: new Date().toISOString(),
        updatedBy: actor.userName,
      };
      const idx = mockDb.agencySettings.findIndex((s) => s.agencyId === agencyId);
      if (idx >= 0) mockDb.agencySettings[idx] = updated;
      else mockDb.agencySettings.push(updated);
      saveDatabase();
      res.json({ settings: updated });
    },
  );

  // ── AUTHORIZED SCREEN SHARING SESSIONS ───────────────────────────────────
  router.get('/screen-share/sessions', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const sessions = mockDb.screenShareSessions.filter(
      (s) => (!actor.agencyId || s.agencyId === actor.agencyId) && s.status !== 'ended' && s.status !== 'rejected',
    );
    res.json({ sessions });
  });

  router.post('/screen-share/invite', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const viewerUserId = sanitizeString(req.body.viewerUserId) || null;
    const viewer = viewerUserId ? mockDb.users.find((u) => u.id === viewerUserId) : null;
    if (viewer && actor.agencyId && viewer.agencyId !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency screen sharing is strictly blocked.' });
      return;
    }

    const session: ScreenShareSession = {
      id: `scr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      agencyId: actor.agencyId || 'ag-1',
      presenterUserId: actor.userId,
      presenterName: actor.userName,
      viewerUserId: viewer?.id || null,
      viewerName: viewer?.name || null,
      accountNumber: sanitizeString(req.body.accountNumber || 'Live Session'),
      status: viewer ? 'pending_acceptance' : 'active',
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    mockDb.screenShareSessions.unshift(session);
    io.emit('screen-share:updated', session);
    saveDatabase();
    res.status(201).json({ session });
  });

  router.post('/screen-share/:id/accept', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const session = mockDb.screenShareSessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Screen share session not found' });
      return;
    }
    if (actor.agencyId && session.agencyId !== actor.agencyId) {
      res.status(403).json({ error: 'Cross-agency viewer join blocked' });
      return;
    }
    session.status = 'active';
    session.viewerUserId = actor.userId;
    session.viewerName = actor.userName;
    io.emit('screen-share:updated', session);
    saveDatabase();
    res.json({ session });
  });

  router.post('/screen-share/:id/reject', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const session = mockDb.screenShareSessions.find((s) => s.id === req.params.id);
    if (!session || (actor.agencyId && session.agencyId !== actor.agencyId)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    session.status = 'rejected';
    session.endedAt = new Date().toISOString();
    io.emit('screen-share:updated', session);
    saveDatabase();
    res.json({ session });
  });

  router.post('/screen-share/:id/stop', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActorContext(req);
    const session = mockDb.screenShareSessions.find((s) => s.id === req.params.id);
    if (!session || (actor.agencyId && session.agencyId !== actor.agencyId)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    session.status = 'ended';
    session.endedAt = new Date().toISOString();
    io.emit('screen-share:updated', session);
    saveDatabase();
    res.json({ session });
  });

  return router;
}
