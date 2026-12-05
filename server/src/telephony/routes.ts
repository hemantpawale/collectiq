import { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireRole, sanitizeString } from '../middleware/auth.ts';
import { canAccessCallRecord } from './access.ts';
import { decryptSecret } from './crypto.ts';
import { maskPhoneNumber, normalizeToE164 } from './phone.ts';
import { TelephonyProvider } from './provider.ts';
import { runPreCallChecks } from './routing.ts';
import { telephonyStore } from './store.ts';
import { TelephonyCallRecord } from './types.ts';

function generateSilentWavBuffer(durationSec = 2): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSec;
  const buffer = Buffer.alloc(44 + numSamples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 2, 40);
  // Subtle audible tone so in-app audio player has real waveform duration
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 1200);
    buffer.writeInt16LE(val, 44 + i * 2);
  }
  return buffer;
}

export function createTelephonyRouter(provider: TelephonyProvider, io: SocketIOServer): Router {
  const router = Router();

  // Softphone config for logged-in agent (never exposes VOBIZ_AUTH_ID / VOBIZ_AUTH_TOKEN)
  router.get('/softphone-config', authenticate, async (req: AuthedRequest, res) => {
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const endpoint =
      telephonyStore.endpoints.find((e) => e.agentId === user?.id || e.agentName === user?.name) ||
      telephonyStore.endpoints[0];

    const isSuperAdmin = user?.role === 'Super Admin';
    let liveSuperNumbers: typeof telephonyStore.numbers = [];
    if (isSuperAdmin) {
      const purchased = await provider.getPurchasedNumbers().catch(() => []);
      liveSuperNumbers = purchased.map((p, idx) => ({
        id: `vobiz-live-${idx + 1}`,
        number: p.number,
        label: p.region ? `${p.number} (${p.region})` : p.number,
        campaignDefault: 'Default',
        groupDefault: 'HQ',
        applicationId: telephonyStore.applicationId,
        active: p.active,
      }));
    }

    const assignedRecord = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user?.id &&
        n.agencyId === user?.agencyId &&
        n.status === 'active',
    );
    const assignedNumber = assignedRecord?.phoneNumber
      ? normalizeToE164(assignedRecord.phoneNumber)
      : null;

    const finalNumbers = isSuperAdmin
      ? liveSuperNumbers
      : assignedNumber
        ? [
            {
              id: 'assigned-did',
              number: assignedNumber,
              label: assignedNumber,
              campaignDefault: 'Assigned',
              groupDefault: user?.team || 'HQ',
              applicationId: telephonyStore.applicationId,
              active: true,
            },
          ]
        : [];

    res.json({
      providerMode: provider.mode,
      wssUrl: process.env.VOBIZ_WSS_URL || 'wss://registrar.vobiz.ai:8089/ws',
      endpoint: endpoint
        ? {
            username: endpoint.username,
            password: decryptSecret(endpoint.password),
            sipUri: endpoint.sipUri,
            registered: endpoint.registered,
          }
        : null,
      walletBalanceInr: isSuperAdmin ? telephonyStore.walletBalanceInr : 0,
      numbers: finalNumbers,
      assignedMobileNumber: assignedNumber,
      canEditCallerId: isSuperAdmin,
      compliance: {
        ...telephonyStore.compliance,
        lowWalletWarningInr: isSuperAdmin ? telephonyStore.compliance.lowWalletWarningInr : 0,
      },
    });
  });

  // Strict 1-to-1 Caller ID endpoint for Softphone
  router.get('/softphone/caller-id', authenticate, (req: AuthedRequest, res) => {
    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const activeDid = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user.id &&
        n.agencyId === user.agencyId &&
        n.status === 'active',
    );
    res.json({
      callerId: activeDid?.phoneNumber ? normalizeToE164(activeDid.phoneNumber) : null,
      agencyId: user.agencyId,
      userId: user.id,
    });
  });

  // Live VOBIZ purchased numbers list (Super Admin only)
  router.get('/vobiz-numbers', authenticate, requireRole('Super Admin'), async (_req, res) => {
    const purchased = await provider.getPurchasedNumbers();
    const enriched = purchased.map((p) => {
      const assigned = mockDb.assignedNumbers.find(
        (n) => n.phoneNumber === p.number && n.status === 'active',
      );
      return {
        ...p,
        assignedAgencyId: assigned?.agencyId || null,
        assignedUserId: assigned?.assignedUserId || null,
      };
    });
    res.json({ numbers: enriched });
  });

  // Wallet balance & prepaid safeguards (Super Admin exclusive)
  router.get('/balance', authenticate, requireRole('Super Admin'), async (_req, res) => {
    try {
      const info = await provider.getAccountBalance('INR');
      res.json({
        ...info,
        lowWarningInr: telephonyStore.compliance.lowWalletWarningInr,
        minBalanceInr: telephonyStore.compliance.minWalletBalanceInr,
      });
    } catch (err) {
      res.json({
        balanceInr: telephonyStore.walletBalanceInr,
        availableBalance: telephonyStore.walletBalanceInr,
        reservedFunds: 0,
        promotionalBalance: 0,
        currency: 'INR',
        lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
        status: 'active',
        lowWarningInr: telephonyStore.compliance.lowWalletWarningInr,
        minBalanceInr: telephonyStore.compliance.minWalletBalanceInr,
        error: err instanceof Error ? err.message : 'Unable to fetch live balance',
      });
    }
  });

  // Voice Credits & Per-Admin Usage Monitoring (Super Admin exclusive)
  router.get('/credits-usage', authenticate, requireRole('Super Admin'), async (req, res) => {
    const range = sanitizeString(req.query.range) || 'month';
    const fromParam = sanitizeString(req.query.from);
    const toParam = sanitizeString(req.query.to);

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    let fromDate = fromParam;
    const toDate = toParam || todayStr;
    if (!fromDate) {
      if (range === 'today') {
        fromDate = todayStr;
      } else if (range === 'week') {
        fromDate = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
      } else {
        fromDate = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      }
    }

    let balanceDetails = {
      balanceInr: telephonyStore.walletBalanceInr,
      availableBalance: telephonyStore.walletBalanceInr,
      reservedFunds: 0,
      promotionalBalance: 0,
      currency: 'INR',
      lowBalanceThreshold: telephonyStore.compliance.lowWalletWarningInr,
      status: 'active',
    };
    let transactions: Awaited<ReturnType<typeof provider.getTransactions>> = [];
    let vobizError: string | null = null;

    try {
      const [bal, txs] = await Promise.all([
        provider.getAccountBalance('INR'),
        provider.getTransactions().catch(() => []),
      ]);
      balanceDetails = bal;
      transactions = txs;
    } catch (err) {
      vobizError = err instanceof Error ? err.message : 'Using cached balance';
    }

    const inRange = (iso?: string) => {
      if (!iso) return true;
      const d = iso.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    const rangedCalls = telephonyStore.calls.filter((c) => inRange(c.startedAt));
    const rangedDebits = transactions.filter(
      (t) => t.type.toLowerCase().startsWith('debit') && inRange(t.createdAt),
    );
    const txDebitSum = rangedDebits.reduce((s, t) => s + t.amount, 0);
    const callCostSum = rangedCalls.reduce((s, c) => s + (c.costInr || 0), 0);
    const totalCreditsUsed = Number((txDebitSum > 0 ? txDebitSum : callCostSum).toFixed(2));

    const adminUsers = mockDb.users.filter((u) => u.role !== 'Super Admin');
    const perAdmin = adminUsers.map((u) => {
      const assignedRec = mockDb.assignedNumbers.find(
        (n) => n.assignedUserId === u.id && n.status === 'active',
      );
      const assignedNorm = assignedRec?.phoneNumber
        ? normalizeToE164(assignedRec.phoneNumber)
        : u.assignedMobileNumber
          ? normalizeToE164(u.assignedMobileNumber)
          : null;
      const userCalls = rangedCalls.filter((c) => {
        if (c.userId || c.agentId) {
          return c.userId === u.id || c.agentId === u.id;
        }
        if (assignedRec && c.assignedNumberId) {
          return c.assignedNumberId === assignedRec.id;
        }
        return false;
      });
      const totalCalls = userCalls.length;
      const totalDurationSec = userCalls.reduce((s, c) => s + (c.durationSec || 0), 0);
      const totalCreditsUsedInr = Number(
        userCalls.reduce((s, c) => s + (c.callCost ?? c.costInr ?? 0), 0).toFixed(2),
      );
      const avgCostPerCallInr = totalCalls ? Number((totalCreditsUsedInr / totalCalls).toFixed(2)) : 0;
      return {
        userId: u.id,
        agencyId: u.agencyId,
        name: u.name,
        email: u.email,
        role: u.role,
        assignedMobileNumber: assignedNorm || 'Unassigned',
        assignedNumberId: assignedRec?.id || null,
        totalCalls,
        totalDurationSec,
        totalCreditsUsedInr,
        avgCostPerCallInr,
      };
    });

    const perAgency = mockDb.agencies.map((agency) => {
      const agencyEmployees = perAdmin.filter((u) => u.agencyId === agency.id);
      const agencyUserIds = new Set(agencyEmployees.map((u) => u.userId));
      const agencyCalls = rangedCalls.filter(
        (c) => c.agencyId === agency.id || (c.userId && agencyUserIds.has(c.userId)) || (c.agentId && agencyUserIds.has(c.agentId)),
      );
      const totalCalls = agencyCalls.length;
      const totalDurationSec = agencyCalls.reduce((s, c) => s + (c.durationSec || 0), 0);
      const totalCreditsUsedInr = Number(
        agencyCalls.reduce((s, c) => s + (c.callCost ?? c.costInr ?? 0), 0).toFixed(2),
      );
      const avgCostPerCallInr = totalCalls ? Number((totalCreditsUsedInr / totalCalls).toFixed(2)) : 0;
      const usedSeats = mockDb.users.filter(
        (u) => u.agencyId === agency.id && u.active && u.role !== 'Agency Admin' && u.role !== 'Admin',
      ).length;
      const assignedNumbersCount = mockDb.assignedNumbers.filter(
        (n) => n.agencyId === agency.id && n.status !== 'released',
      ).length;
      return {
        agencyId: agency.id,
        agencyName: agency.agencyName,
        status: agency.status,
        maxSeats: agency.maxSeats,
        usedSeats,
        assignedNumbersCount,
        totalCalls,
        totalDurationSec,
        totalCreditsUsedInr,
        avgCostPerCallInr,
        employees: agencyEmployees,
      };
    });

    const threshold = telephonyStore.compliance.lowWalletWarningInr;
    const lowCreditAlert = balanceDetails.availableBalance < threshold;
    if (lowCreditAlert) {
      const alreadyNotified = mockDb.notifications.some(
        (n) => !n.read && n.title === 'Low Voice Credits Alert',
      );
      if (!alreadyNotified) {
        mockDb.notifications.unshift({
          id: `ntf-low-credit-${Date.now()}`,
          title: 'Low Voice Credits Alert',
          message: `Low Voice Credits: Your available balance is ₹${balanceDetails.availableBalance.toFixed(2)} (threshold ₹${threshold}). Please recharge your VOBIZ account to avoid call interruptions.`,
          severity: 'warning',
          read: false,
          createdAt: new Date().toISOString(),
        });
        io.emit('badge:counts', mockDb.getBadgeCounts());
      }
      io.emit('credits:low', {
        availableBalance: balanceDetails.availableBalance,
        threshold,
      });
    }

    res.json({
      range: { fromDate, toDate, preset: range },
      balance: {
        ...balanceDetails,
        configuredThreshold: threshold,
      },
      totalCreditsUsed,
      lowCreditAlert,
      perAgency,
      perAdmin,
      transactions: transactions.slice(0, 30),
      vobizError,
    });
  });

  // Setup Vobiz Application
  router.post('/application/setup', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';
    try {
      const result = await provider.setupApplication(
        `${publicBase}/webhooks/vobiz${secret}/answer`,
        `${publicBase}/webhooks/vobiz${secret}/hangup`,
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Application setup failed' });
    }
  });

  // Create lead from unknown incoming caller
  router.post('/leads', authenticate, (req: AuthedRequest, res) => {
    const schema = z.object({
      customerName: z.string().min(2),
      phone: z.string().min(6),
      city: z.string().default('Mumbai'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid lead details' });
      return;
    }
    const e164 = normalizeToE164(parsed.data.phone) || parsed.data.phone;
    const newAcc = {
      id: `acc-${Date.now()}`,
      accountNumber: `AC-${Math.floor(20261000 + Math.random() * 8999)}`,
      customerName: sanitizeString(parsed.data.customerName),
      crNumber: `CR-${Math.floor(901000 + Math.random() * 8999)}`,
      phone: e164,
      altPhone: e164,
      email: 'lead@solvance.invalid',
      address: parsed.data.city,
      city: sanitizeString(parsed.data.city),
      source: 'Inbound Call',
      campaign: 'Inbound-Leads',
      group: 'North-A',
      bucket: 'B0 (1-30)',
      tcl: 'TCL-Standard',
      fosId: 'fos-1',
      fosName: 'Vikram Singh',
      agentId: req.user?.sub || 'usr-1',
      agentName: req.user?.name || 'Aarav Mehta',
      principalAmount: 0,
      overdueAmount: 0,
      ptpAmount: 0,
      dpd: 0,
      disposition: 'CBK' as const,
      dpCode: 'CBK-1',
      vintage: '0-3M',
      lastContactedAt: new Date().toISOString(),
      nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
      status: 'Active' as const,
    };
    mockDb.accounts.unshift(newAcc);
    res.status(201).json({ account: newAcc });
  });

  // Outbound call
  const outboundSchema = z.object({
    to: z.string().min(6),
    from: z.string().optional(),
    accountId: z.string().optional(),
    sipRegistered: z.boolean().optional(),
    micGranted: z.boolean().optional(),
  });

  router.post('/calls/outbound', authenticate, async (req: AuthedRequest, res) => {
    const parsed = outboundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid outbound call request' });
      return;
    }

    const user = mockDb.users.find((u) => u.id === req.user?.sub);
    const check = runPreCallChecks({
      phone: parsed.data.to,
      accountId: parsed.data.accountId,
      agentId: user?.id,
      agentStatus: user?.status || 'Available',
      sipRegistered: parsed.data.sipRegistered ?? true,
      micGranted: parsed.data.micGranted ?? true,
    });

    if (!check.allowed || !check.e164) {
      res.status(400).json({ error: check.reason || 'Pre-call check failed' });
      return;
    }
    telephonyStore.recentCallTimestamps.push(Date.now());

    const account = parsed.data.accountId
      ? mockDb.accounts.find((a) => a.id === parsed.data.accountId || a.accountNumber === parsed.data.accountId)
      : mockDb.accounts.find((a) => normalizeToE164(a.phone) === check.e164);

    const assignedRecord = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user?.id &&
        n.agencyId === user?.agencyId &&
        n.status === 'active',
    );
    const userAssignedNumber = assignedRecord?.phoneNumber || null;

    if (
      (user?.role === 'Admin' || user?.role === 'Agency Admin' || user?.role === 'Employee') &&
      !userAssignedNumber
    ) {
      res.status(403).json({
        error: 'No mobile number assigned to your account. To update or change your assigned mobile number, please contact your Super Admin.',
      });
      return;
    }

    const requestedCallerId = normalizeToE164(
      String(parsed.data.from || req.body.callerId || ''),
    );
    const callerId =
      user?.role !== 'Super Admin' && userAssignedNumber
        ? normalizeToE164(userAssignedNumber)
        : requestedCallerId;

    if (!callerId) {
      res.status(400).json({ error: 'Please select a valid VOBIZ Caller ID before placing a call.' });
      return;
    }

    const source = req.body.source === 'softphone' ? 'softphone' : 'api';
    const publicBase = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
    const secret = process.env.VOBIZ_WEBHOOK_SECRET ? `/${process.env.VOBIZ_WEBHOOK_SECRET}` : '';

    try {
      const record = await provider.placeCall({
        from: callerId,
        to: check.e164,
        answerUrl: `${publicBase}/webhooks/vobiz${secret}/answer?dir=outbound&source=${source}&callerId=${encodeURIComponent(callerId)}`,
        hangupUrl: `${publicBase}/webhooks/vobiz${secret}/hangup?dir=outbound&source=${source}`,
        accountId: account?.id,
        accountNumber: account?.accountNumber,
        customerName: account?.customerName,
        overdueAmount: account?.overdueAmount,
        agentId: user?.id,
        agentName: user?.name,
        campaign: account?.campaign,
      });
      record.agencyId = user?.agencyId ?? null;
      record.userId = user?.id;
      record.assignedNumberId = assignedRecord?.id;
      record.callerId = record.from;
      record.recipientNumber = record.to;
      record.durationSeconds = record.durationSec;
      record.callCost = record.costInr;
      telephonyStore.recordAudit(user?.name || 'Agent', 'OUTBOUND_CALL', record.callUuid);
      res.status(201).json({ call: record });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to place call' });
    }
  });

  // Answer / Reject incoming call (mock/browser sync)
  router.post('/calls/:callUuid/answer', authenticate, (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    call.status = 'in-progress';
    call.answeredAt = new Date().toISOString();
    call.agentId = req.user?.sub || call.agentId;
    call.agentName = req.user?.name || call.agentName;
    io.emit('call:updated', call);
    res.json({ call });
  });

  router.post('/calls/:callUuid/reject', authenticate, async (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    call.status = 'missed';
    call.endedAt = new Date().toISOString();
    call.hangupCause = 'CALL_REJECTED';

    mockDb.tasks.unshift({
      id: `tsk-rej-${Date.now()}`,
      title: `Missed call callback: ${call.customerName || call.maskedFrom}`,
      description: `Rejected/missed inbound call (${call.maskedFrom}).`,
      column: 'todo',
      priority: 'High',
      assignee: req.user?.name || 'Rohan Verma',
      accountNumber: call.accountNumber || 'NEW-LEAD',
      dueDate: new Date().toISOString().slice(0, 10),
      tags: ['Missed Call', 'Callback'],
    });
    mockDb.notifications.unshift({
      id: `ntf-rej-${Date.now()}`,
      title: 'Missed Inbound Call',
      message: `Call from ${call.customerName || call.maskedFrom} was missed. Callback task created.`,
      accountNumber: call.accountNumber,
      severity: 'warning',
      read: false,
      createdAt: new Date().toISOString(),
    });
    io.emit('badge:counts', mockDb.getBadgeCounts());
    io.emit('call:missed', call);
    res.json({ call });
  });

  router.post('/calls/:callUuid/hangup', authenticate, async (req, res) => {
    await provider.hangup(String(req.params.callUuid));
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    res.json({ call });
  });

  router.post('/calls/:callUuid/hold', authenticate, async (req, res) => {
    const onHold = Boolean(req.body.onHold);
    await provider.hold(String(req.params.callUuid), onHold);
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    res.json({ call });
  });

  router.post('/calls/:callUuid/transfer', authenticate, async (req, res) => {
    const schema = z.object({ target: z.string().min(2), mode: z.enum(['blind', 'attended']).default('blind') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid transfer target' });
      return;
    }
    await provider.transfer(String(req.params.callUuid), parsed.data.target, parsed.data.mode);
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    res.json({ call });
  });

  router.post('/calls/:callUuid/dtmf', authenticate, async (req, res) => {
    const digits = sanitizeString(req.body.digits);
    if (!/^[0-9*#]+$/.test(digits)) {
      res.status(400).json({ error: 'Invalid DTMF digits' });
      return;
    }
    await provider.sendDigits(String(req.params.callUuid), digits);
    res.json({ ok: true });
  });

  // Required After-Call Wrap-Up
  const wrapupSchema = z.object({
    disposition: z.string().min(2),
    notes: z.string().trim().min(5, 'Call remark is compulsory after call (minimum 5 characters)'),
    nextActionDate: z.string().optional(),
  });

  router.post('/calls/:callUuid/wrapup', authenticate, (req: AuthedRequest, res) => {
    const parsed = wrapupSchema.safeParse(req.body);
    const call = telephonyStore.calls.find((c) => c.callUuid === req.params.callUuid);
    if (!call) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: 'Call remark is compulsory after every call (minimum 5 characters)' });
      return;
    }

    call.disposition = parsed.data.disposition as TelephonyCallRecord['disposition'];
    call.wrapUpNotes = sanitizeString(parsed.data.notes);
    call.nextActionDate = parsed.data.nextActionDate;

    const actor = req.user?.name || call.agentName || 'Agent';
    const now = new Date().toISOString();

    if (call.accountId) {
      const account = mockDb.accounts.find((a) => a.id === call.accountId);
      if (account) {
        if (['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'].includes(parsed.data.disposition)) {
          account.disposition = parsed.data.disposition as typeof account.disposition;
        }
        account.lastContactedAt = now;
        if (parsed.data.nextActionDate) {
          account.nextFollowUpAt = new Date(parsed.data.nextActionDate).toISOString();
        }
        mockDb.callLogs.unshift({
          id: `call-${Date.now()}`,
          accountId: account.id,
          agentName: actor,
          disposition: account.disposition,
          durationSec: call.durationSec,
          notes: call.wrapUpNotes,
          calledAt: now,
        });
        mockDb.history.unshift({
          id: `his-${Date.now()}`,
          accountNumber: account.accountNumber,
          customerName: account.customerName,
          actor,
          actorRole: req.user?.role || 'Agent',
          type: 'Call',
          summary: `Call (${call.direction}, ${call.durationSec}s) wrapped up as ${parsed.data.disposition}: ${call.wrapUpNotes}`,
          timestamp: now,
        });
      }
    }

    const activity = {
      id: `act-${Date.now()}`,
      type: (parsed.data.disposition === 'CBK' ? 'CBK' : 'PTP') as 'PTP' | 'CBK',
      message: `${actor} completed ${call.direction} call on ${call.accountNumber || call.maskedTo} (${parsed.data.disposition})`,
      agentName: actor,
      accountNumber: call.accountNumber || 'LEAD',
      timestamp: now,
    };
    mockDb.liveActivity.unshift(activity);
    io.emit('activity:new', activity);
    io.emit('call:updated', call);

    res.json({ call });
  });

  // Simulate incoming call (mock/dev)
  router.post('/calls/simulate-incoming', authenticate, (req: AuthedRequest, res) => {
    const unknown = Boolean(req.body?.unknown);
    const missed = Boolean(req.body?.missed);
    const acc = unknown ? undefined : mockDb.accounts[Math.floor(Math.random() * 15)];
    const callerPhone = acc ? acc.phone : `+919820${Math.floor(100000 + Math.random() * 899999)}`;
    const callUuid = `sim-in-${Date.now()}`;

    const record: TelephonyCallRecord = {
      id: `tcall-${Date.now()}`,
      callUuid,
      direction: 'inbound',
      from: callerPhone,
      to: telephonyStore.numbers[0].number,
      maskedFrom: maskPhoneNumber(callerPhone),
      maskedTo: telephonyStore.numbers[0].number,
      accountId: acc?.id,
      accountNumber: acc?.accountNumber,
      customerName: acc?.customerName || 'Unknown Caller',
      overdueAmount: acc?.overdueAmount,
      agentId: req.user?.sub,
      agentName: req.user?.name,
      campaign: acc?.campaign,
      status: missed ? 'missed' : 'ringing',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      billsec: 0,
      costInr: 0,
      recordingReady: false,
      conferenceRoom: `conf-${callUuid}`,
    };
    telephonyStore.calls.unshift(record);

    if (missed) {
      mockDb.tasks.unshift({
        id: `tsk-sim-${Date.now()}`,
        title: `Missed call callback: ${record.customerName}`,
        description: `Simulated missed inbound call (${record.maskedFrom}).`,
        column: 'todo',
        priority: 'High',
        assignee: req.user?.name || 'Rohan Verma',
        accountNumber: record.accountNumber || 'NEW-LEAD',
        dueDate: new Date().toISOString().slice(0, 10),
        tags: ['Missed Call', 'Callback'],
      });
      mockDb.notifications.unshift({
        id: `ntf-sim-${Date.now()}`,
        title: 'Missed Inbound Call',
        message: `Missed call from ${record.customerName}. Callback task created.`,
        accountNumber: record.accountNumber,
        severity: 'warning',
        read: false,
        createdAt: new Date().toISOString(),
      });
      io.emit('badge:counts', mockDb.getBadgeCounts());
      io.emit('call:missed', record);
    } else {
      io.emit('call:incoming', record);
    }

    res.status(201).json({ call: record });
  });

  // Call history & live calls (scoped by RBAC)
  router.get('/calls', authenticate, (req: AuthedRequest, res) => {
    const direction = sanitizeString(req.query.direction);
    const status = sanitizeString(req.query.status);
    const search = sanitizeString(req.query.search).toLowerCase();

    const items = telephonyStore.calls.filter((c) => {
      if (!canAccessCallRecord(req.user, c)) return false;
      if (direction && direction !== 'all' && c.direction !== direction) return false;
      if (status && status !== 'all' && c.status !== status) return false;
      if (
        search &&
        !`${c.accountNumber || ''} ${c.customerName || ''} ${c.agentName || ''} ${c.maskedTo} ${c.maskedFrom} ${c.disposition || ''}`
          .toLowerCase()
          .includes(search)
      ) {
        return false;
      }
      return true;
    });

    res.json({ calls: items });
  });

  // Secure recording playback (permission-checked + immutable audit log)
  router.get('/recordings/:callUuid/stream', authenticate, async (req: AuthedRequest, res) => {
    const call = telephonyStore.calls.find(
      (c) => c.callUuid === req.params.callUuid || c.vobizCallUuid === req.params.callUuid,
    );
    if (!call || !call.recordingReady) {
      res.status(404).json({ error: 'Recording not found' });
      return;
    }
    if (!canAccessCallRecord(req.user, call)) {
      res.status(403).json({ error: 'You can only access recordings for your own assigned number and account' });
      return;
    }
    telephonyStore.recordAudit(req.user?.name || 'User', 'PLAY_RECORDING', call.callUuid);

    if (provider.mode === 'vobiz' && provider.fetchRecordingAudio) {
      const audio = await provider.fetchRecordingAudio(call);
      if (!audio) {
        res.status(404).json({
          error:
            'Real call recording is not available from VOBIZ for this call yet (it may still be processing or recording was not captured).',
        });
        return;
      }
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', audio.contentType);
      res.setHeader('Content-Length', String(audio.buffer.length));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Disposition', `${disposition}; filename="${call.callUuid}.${audio.ext}"`);
      res.send(audio.buffer);
      return;
    }

    const wav = generateSilentWavBuffer(Math.max(2, Math.min(30, call.durationSec || 5)));
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wav.length));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `${disposition}; filename="${call.callUuid}.wav"`);
    res.send(wav);
  });

  // Supervisor Live Board
  router.get('/supervisor/live', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    const activeCalls = telephonyStore.calls.filter((c) =>
      ['initiating', 'ringing', 'in-progress', 'on-hold'].includes(c.status),
    );
    res.json({
      activeCalls,
      queueLength: activeCalls.filter((c) => c.status === 'ringing').length,
      avgWaitSec: 14,
      endpoints: telephonyStore.endpoints,
    });
  });

  router.post(
    '/supervisor/:callUuid/control',
    authenticate,
    requireRole('Admin', 'Manager'),
    async (req: AuthedRequest, res) => {
      const schema = z.object({ mode: z.enum(['listen', 'whisper', 'barge', 'force-end']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid supervisor control mode' });
        return;
      }
      await provider.supervisorControl(String(req.params.callUuid), parsed.data.mode);
      telephonyStore.recordAudit(
        req.user?.name || 'Supervisor',
        `SUPERVISOR_${parsed.data.mode.toUpperCase()}`,
        String(req.params.callUuid),
      );
      res.json({ ok: true });
    },
  );

  // Endpoints CRUD
  router.get('/endpoints', authenticate, (_req, res) => {
    res.json({ endpoints: telephonyStore.endpoints, numbers: telephonyStore.numbers });
  });

  router.post('/endpoints', authenticate, requireRole('Super Admin'), async (req, res) => {
    const schema = z.object({
      username: z.string().min(3),
      password: z.string().min(6),
      agentId: z.string().min(2),
      agentName: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid endpoint details' });
      return;
    }
    const ep = await provider.createEndpoint(
      sanitizeString(parsed.data.username),
      parsed.data.password,
      parsed.data.agentId,
      sanitizeString(parsed.data.agentName),
    );
    res.status(201).json({ endpoint: ep });
  });

  router.delete('/endpoints/:id', authenticate, requireRole('Super Admin'), async (req, res) => {
    await provider.deleteEndpoint(String(req.params.id));
    res.json({ deleted: true });
  });

  // Compliance, DND & Settings
  router.get('/compliance', authenticate, (_req, res) => {
    res.json({
      compliance: telephonyStore.compliance,
      dndList: Array.from(telephonyStore.dndList),
      auditLogs: telephonyStore.auditLogs.slice(0, 40),
    });
  });

  router.patch('/compliance', authenticate, requireRole('Super Admin'), (req: AuthedRequest, res) => {
    const body = req.body || {};
    if (typeof body.callingHoursStart === 'string') telephonyStore.compliance.callingHoursStart = body.callingHoursStart;
    if (typeof body.callingHoursEnd === 'string') telephonyStore.compliance.callingHoursEnd = body.callingHoursEnd;
    if (typeof body.maxDailyAttemptsPerAccount === 'number') {
      telephonyStore.compliance.maxDailyAttemptsPerAccount = Math.max(1, Math.min(20, body.maxDailyAttemptsPerAccount));
    }
    if (typeof body.recordingEnabled === 'boolean') telephonyStore.compliance.recordingEnabled = body.recordingEnabled;
    if (typeof body.enforceDnd === 'boolean') telephonyStore.compliance.enforceDnd = body.enforceDnd;
    if (typeof body.enableCampaigns === 'boolean') telephonyStore.compliance.enableCampaigns = body.enableCampaigns;
    if (typeof body.outboundKillSwitch === 'boolean') telephonyStore.compliance.outboundKillSwitch = body.outboundKillSwitch;
    if (typeof body.dialAllowListOnly === 'boolean') telephonyStore.compliance.dialAllowListOnly = body.dialAllowListOnly;
    if (Array.isArray(body.dialAllowList)) {
      telephonyStore.compliance.dialAllowList = body.dialAllowList
        .map((n: unknown) => normalizeToE164(String(n || '')))
        .filter((n: string | null): n is string => Boolean(n));
    }
    if (typeof body.minWalletBalanceInr === 'number') telephonyStore.compliance.minWalletBalanceInr = Math.max(0, body.minWalletBalanceInr);
    if (typeof body.lowWalletWarningInr === 'number') telephonyStore.compliance.lowWalletWarningInr = Math.max(0, body.lowWalletWarningInr);
    if (typeof body.maxCps === 'number') telephonyStore.compliance.maxCps = Math.max(1, body.maxCps);
    if (typeof body.maxConcurrency === 'number') telephonyStore.compliance.maxConcurrency = Math.max(1, body.maxConcurrency);
    if (typeof body.dailyOrgCallCap === 'number') telephonyStore.compliance.dailyOrgCallCap = Math.max(1, body.dailyOrgCallCap);
    if (typeof body.perAgentDailyMinuteCap === 'number') telephonyStore.compliance.perAgentDailyMinuteCap = Math.max(1, body.perAgentDailyMinuteCap);
    telephonyStore.recordAudit(req.user?.name || 'Admin', 'UPDATE_COMPLIANCE', 'telephony');
    saveDatabase();
    res.json({ compliance: telephonyStore.compliance });
  });

  router.post('/dnd', authenticate, requireRole('Super Admin'), (req, res) => {
    const e164 = normalizeToE164(String(req.body.phone || ''));
    if (!e164) {
      res.status(400).json({ error: 'Invalid phone number' });
      return;
    }
    telephonyStore.dndList.add(e164);
    res.status(201).json({ dndList: Array.from(telephonyStore.dndList) });
  });

  router.delete('/dnd/:phone', authenticate, requireRole('Super Admin'), (req, res) => {
    const decoded = decodeURIComponent(String(req.params.phone));
    telephonyStore.dndList.delete(decoded);
    res.json({ dndList: Array.from(telephonyStore.dndList) });
  });

  // Health, Connection Test, Webhook Test, CDR Sync
  router.get('/health', authenticate, (_req, res) => {
    const errorRate =
      telephonyStore.apiRequestsCount > 0
        ? Number(((telephonyStore.apiErrorsCount / telephonyStore.apiRequestsCount) * 100).toFixed(1))
        : 0;
    res.json({
      providerMode: provider.mode,
      registeredAgents: telephonyStore.endpoints.filter((e) => e.registered).length,
      totalEndpoints: telephonyStore.endpoints.length,
      lastWebhook: telephonyStore.webhookLogs[0] || null,
      recentWebhooks: telephonyStore.webhookLogs.slice(0, 10),
      apiErrorRatePct: errorRate,
    });
  });

  router.post('/test-connection', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const result = await provider.testConnection();
    res.json(result);
  });

  router.post('/test-webhook', authenticate, requireRole('Admin', 'Manager'), (_req, res) => {
    const entry = {
      id: `wh-test-${Date.now()}`,
      event: 'test-ping',
      callUuid: `test-${Date.now()}`,
      verified: true,
      receivedAt: new Date().toISOString(),
    };
    telephonyStore.webhookLogs.unshift(entry);
    res.json({ ok: true, webhook: entry });
  });

  router.post('/cdr/sync', authenticate, requireRole('Admin', 'Manager'), async (_req, res) => {
    const result = await provider.syncCdrs();
    res.json(result);
  });

  // Telephony Reports (scoped by RBAC)
  router.get('/reports', authenticate, (req: AuthedRequest, res) => {
    const calls = telephonyStore.calls.filter((c) => canAccessCallRecord(req.user, c));
    const total = calls.length || 1;
    const missed = calls.filter((c) => c.status === 'missed').length;
    const connected = calls.filter((c) => c.durationSec > 0).length;
    const totalTalkSec = calls.reduce((s, c) => s + c.durationSec, 0);
    const totalCost = calls.reduce((s, c) => s + c.costInr, 0);

    const byAgentMap = new Map<string, { agent: string; calls: number; connected: number; talkSec: number }>();
    calls.forEach((c) => {
      const name = c.agentName || 'Unassigned';
      const cur = byAgentMap.get(name) || { agent: name, calls: 0, connected: 0, talkSec: 0 };
      cur.calls += 1;
      if (c.durationSec > 0) cur.connected += 1;
      cur.talkSec += c.durationSec;
      byAgentMap.set(name, cur);
    });

    res.json({
      summary: {
        totalCalls: calls.length,
        connectRatePct: Number(((connected / total) * 100).toFixed(1)),
        missedRatePct: Number(((missed / total) * 100).toFixed(1)),
        avgHandleTimeSec: connected ? Math.round(totalTalkSec / connected) : 0,
        totalTalkMin: Math.round(totalTalkSec / 60),
        avgCostInr: Number((totalCost / total).toFixed(2)),
      },
      byAgent: Array.from(byAgentMap.values()),
    });
  });

  // Bulk Campaigns (Phase 2, feature flagged)
  router.get('/campaigns', authenticate, (_req, res) => {
    res.json({
      enabled: telephonyStore.compliance.enableCampaigns,
      campaigns: telephonyStore.campaigns,
    });
  });

  router.post('/campaigns', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const schema = z.object({
      name: z.string().min(3),
      callerId: z.string().min(6),
      pacingCallsPerMin: z.number().min(1).max(60).default(10),
      leads: z.array(z.string()).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campaign payload' });
      return;
    }

    let dndSkipped = 0;
    let validLeads = 0;
    for (const raw of parsed.data.leads) {
      const e164 = normalizeToE164(raw);
      if (!e164 || telephonyStore.dndList.has(e164)) {
        dndSkipped += 1;
      } else {
        validLeads += 1;
      }
    }

    const camp = {
      id: `camp-${Date.now()}`,
      name: sanitizeString(parsed.data.name),
      callerId: parsed.data.callerId,
      status: 'Draft' as const,
      pacingCallsPerMin: parsed.data.pacingCallsPerMin,
      totalLeads: validLeads,
      dialed: 0,
      connected: 0,
      dndSkipped,
      createdAt: new Date().toISOString(),
    };
    telephonyStore.campaigns.unshift(camp);
    res.status(201).json({ campaign: camp });
  });

  router.post('/campaigns/:id/toggle', authenticate, requireRole('Admin', 'Manager'), (req, res) => {
    const camp = telephonyStore.campaigns.find((c) => c.id === req.params.id);
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }
    camp.status = camp.status === 'Running' ? 'Paused' : 'Running';
    if (camp.status === 'Running' && camp.dialed < camp.totalLeads) {
      camp.dialed = Math.min(camp.totalLeads, camp.dialed + 5);
      camp.connected = Math.min(camp.dialed, camp.connected + 3);
    }
    res.json({ campaign: camp });
  });

  return router;
}
