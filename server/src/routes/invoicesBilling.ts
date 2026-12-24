import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import { authenticate, AuthedRequest, requireActiveSubscription, requireRole, sanitizeString } from '../middleware/auth.ts';
import { getActorContext } from '../services/rbacPolicy.ts';
import { EmployeeInvoice } from '../types.ts';

function generateInvoiceNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `INV-${datePart}-${rand}`;
}

export function createInvoicesBillingRouter(): Router {
  const router = Router();

  router.get(
    '/admin/invoices',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin', 'Manager'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const search = sanitizeString(req.query.search).toLowerCase();
      const from = sanitizeString(req.query.from);
      const to = sanitizeString(req.query.to);
      const status = sanitizeString(req.query.status);

      const items = mockDb.employeeInvoices.filter((inv) => {
        if (actor.agencyId && inv.agencyId !== actor.agencyId) return false;
        if (status && inv.status !== status) return false;
        const day = inv.createdAt.slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
        if (search) {
          const hay = `${inv.invoiceNumber} ${inv.employeeName} ${inv.employeeEmail} ${inv.paymentRef || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      res.json({ invoices: items });
    },
  );

  router.get(
    '/admin/invoices/reconcile-dry-run',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const staff = mockDb.users.filter(
        (u) => u.role !== 'Super Admin' && (!actor.agencyId || u.agencyId === actor.agencyId),
      );

      const missingInvoices = staff
        .filter(
          (u) =>
            !mockDb.employeeInvoices.some(
              (inv) => inv.employeeId === u.id || inv.employeeEmail.toLowerCase() === u.email.toLowerCase(),
            ),
        )
        .map((u) => {
          const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === (u.agencyId || 'ag-1'));
          const plan = sub ? mockDb.subscriptionPlans.find((p) => p.id === sub.planId) : undefined;
          return {
            employeeId: u.id,
            employeeName: u.name,
            employeeEmail: u.email,
            agencyId: u.agencyId || 'ag-1',
            linkedSubscriptionId: sub?.id || null,
            planName: plan?.planName || 'No linked plan (historical gap)',
            canAutoLink: Boolean(sub && plan),
          };
        });

      res.json({
        dryRun: true,
        totalEmployeesChecked: staff.length,
        missingCount: missingInvoices.length,
        missingInvoices,
      });
    },
  );

  router.post(
    '/admin/invoices/repair',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const staff = mockDb.users.filter(
        (u) => u.role !== 'Super Admin' && (!actor.agencyId || u.agencyId === actor.agencyId),
      );
      const nowIso = new Date().toISOString();
      let repairedCount = 0;

      for (const u of staff) {
        const exists = mockDb.employeeInvoices.some(
          (inv) => inv.employeeId === u.id || inv.employeeEmail.toLowerCase() === u.email.toLowerCase(),
        );
        if (exists) continue;
        const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === (u.agencyId || 'ag-1'));
        const plan = sub ? mockDb.subscriptionPlans.find((p) => p.id === sub.planId) : undefined;
        if (!sub || !plan) continue; // Never fabricate payment or tax data for unlinked gaps

        const perSeat = Number(
          ((sub.customPrice || plan.monthlyPrice) / Math.max(1, sub.customMaxSeats || plan.maxEmployeeSeats)).toFixed(2),
        );
        mockDb.employeeInvoices.unshift({
          id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          invoiceNumber: generateInvoiceNumber(),
          onboardingKey: `repair-${u.id}`,
          agencyId: u.agencyId || 'ag-1',
          employeeId: u.id,
          employeeName: u.name,
          employeeEmail: u.email,
          employeeRole: u.role,
          employeeTeam: u.team,
          planId: plan.id,
          planName: plan.planName,
          billingCycle: sub.billingCycle,
          paymentMethod: 'Manual',
          baseAmount: perSeat,
          taxAmount: 0,
          discountAmount: 0,
          totalAmount: perSeat,
          paidAmount: sub.paymentStatus === 'paid' ? perSeat : 0,
          dueAmount: sub.paymentStatus === 'paid' ? 0 : perSeat,
          currency: 'INR',
          billingPeriodStart: sub.startDate,
          billingPeriodEnd: sub.endDate,
          dueDate: sub.endDate,
          status: sub.paymentStatus === 'paid' ? 'paid' : 'postpaid_due',
          paymentRef: `SUB-LINK-${sub.id}`,
          notes: 'Idempotent historical subscription link repair (no fabricated taxes)',
          createdBy: actor.userName,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        repairedCount += 1;
      }

      saveDatabase();
      res.json({ repairedCount });
    },
  );

  const onboardInvoiceSchema = z.object({
    onboardingKey: z.string().min(4).max(120),
    agencyId: z.string().optional(),
    name: z.string().min(2).max(100),
    email: z.string().email(),
    role: z.enum(['Manager', 'Agent', 'FOS', 'Employee']).default('Employee'),
    team: z.string().min(1).max(60).default('Operations'),
    password: z.string().min(6).default('Agent@12345'),
    paymentMethod: z.enum(['UPI', 'Card', 'NEFT', 'Postpaid', 'Manual']),
    paymentConfirmed: z.boolean().default(false),
    paymentCancelled: z.boolean().default(false),
    paymentRef: z.string().max(120).optional(),
    simulateInvoiceFail: z.boolean().optional(),
    simulateProvisionFail: z.boolean().optional(),
  });

  router.post(
    '/admin/employees/onboard-with-invoice',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const parsed = onboardInvoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid onboarding billing payload', details: parsed.error.flatten() });
        return;
      }

      const d = parsed.data;
      const agencyId = actor.agencyId || sanitizeString(d.agencyId) || 'ag-1';
      if (actor.agencyId && agencyId !== actor.agencyId) {
        res.status(403).json({ error: 'Cross-agency employee onboarding denied' });
        return;
      }

      const agency = mockDb.agencies.find((a) => a.id === agencyId);
      if (!agency) {
        res.status(404).json({ error: 'Agency not found' });
        return;
      }

      const cleanEmail = sanitizeString(d.email).toLowerCase();

      // Idempotency check by onboardingKey
      const existingInv = mockDb.employeeInvoices.find((inv) => inv.onboardingKey === d.onboardingKey);
      if (existingInv) {
        const existingUser = existingInv.employeeId
          ? mockDb.users.find((u) => u.id === existingInv.employeeId)
          : mockDb.users.find((u) => u.email.toLowerCase() === cleanEmail);
        res.status(200).json({
          invoice: existingInv,
          employee: existingUser ? { id: existingUser.id, name: existingUser.name, email: existingUser.email, active: existingUser.active } : null,
          deduplicated: true,
        });
        return;
      }

      if (mockDb.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        res.status(409).json({ error: 'An employee with this email already exists' });
        return;
      }

      const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === agencyId);
      const plan = sub
        ? mockDb.subscriptionPlans.find((p) => p.id === sub.planId)
        : mockDb.subscriptionPlans[0];
      if (!plan) {
        res.status(400).json({ error: 'No subscription plan configured for per-user pricing.' });
        return;
      }

      const basePrice = sub?.customPrice ?? plan.monthlyPrice;
      const seatDenom = Math.max(1, sub?.customMaxSeats || plan.maxEmployeeSeats || 1);
      const perUserCharge = Number((basePrice / seatDenom).toFixed(2));
      const now = new Date();
      const nowIso = now.toISOString();
      const periodEnd = new Date(now.getTime() + 30 * 86400000).toISOString().slice(0, 10);

      if (d.simulateInvoiceFail) {
        res.status(502).json({
          error: 'Invoice persistence failed before payment. Draft preserved; no charge or employee created.',
          code: 'INVOICE_CREATE_FAILED',
        });
        return;
      }

      if (d.paymentCancelled) {
        const cancelledInv: EmployeeInvoice = {
          id: `inv-${Date.now()}`,
          invoiceNumber: generateInvoiceNumber(),
          onboardingKey: d.onboardingKey,
          agencyId,
          employeeId: null,
          employeeName: sanitizeString(d.name),
          employeeEmail: cleanEmail,
          employeeRole: d.role,
          employeeTeam: sanitizeString(d.team),
          planId: plan.id,
          planName: plan.planName,
          billingCycle: sub?.billingCycle || 'monthly',
          paymentMethod: d.paymentMethod,
          baseAmount: perUserCharge,
          taxAmount: 0,
          discountAmount: 0,
          totalAmount: perUserCharge,
          paidAmount: 0,
          dueAmount: perUserCharge,
          currency: 'INR',
          billingPeriodStart: nowIso.slice(0, 10),
          billingPeriodEnd: periodEnd,
          dueDate: periodEnd,
          status: 'cancelled',
          paymentRef: null,
          notes: 'Payment cancelled before activation',
          createdBy: actor.userName,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        mockDb.employeeInvoices.unshift(cancelledInv);
        saveDatabase();
        res.status(402).json({
          error: 'Payment cancelled. Employee was not activated.',
          invoice: cancelledInv,
        });
        return;
      }

      const isPostpaid = d.paymentMethod === 'Postpaid';
      if (!isPostpaid && !d.paymentConfirmed) {
        res.status(402).json({
          error: 'Prepaid activation requires confirmed payment and transaction reference.',
          code: 'PAYMENT_CONFIRMATION_REQUIRED',
        });
        return;
      }

      const invoice: EmployeeInvoice = {
        id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        invoiceNumber: generateInvoiceNumber(),
        onboardingKey: d.onboardingKey,
        agencyId,
        employeeId: null,
        employeeName: sanitizeString(d.name),
        employeeEmail: cleanEmail,
        employeeRole: d.role,
        employeeTeam: sanitizeString(d.team),
        planId: plan.id,
        planName: plan.planName,
        billingCycle: sub?.billingCycle || 'monthly',
        paymentMethod: d.paymentMethod,
        baseAmount: perUserCharge,
        taxAmount: 0,
        discountAmount: 0,
        totalAmount: perUserCharge,
        paidAmount: isPostpaid ? 0 : perUserCharge,
        dueAmount: isPostpaid ? perUserCharge : 0,
        currency: 'INR',
        billingPeriodStart: nowIso.slice(0, 10),
        billingPeriodEnd: periodEnd,
        dueDate: periodEnd,
        status: isPostpaid ? 'postpaid_due' : 'paid_pending_activation',
        paymentRef: d.paymentRef ? sanitizeString(d.paymentRef) : null,
        notes: isPostpaid ? 'Postpaid seat activation' : 'Prepaid seat payment verified',
        createdBy: actor.userName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      mockDb.employeeInvoices.unshift(invoice);

      if (d.simulateProvisionFail) {
        saveDatabase();
        res.status(500).json({
          error: 'Payment confirmed, but employee provisioning failed. Retry provisioning against this invoice without recharging.',
          code: 'PAID_ACTIVATION_PENDING',
          invoice,
        });
        return;
      }

      const cleanName = sanitizeString(d.name);
      const newUser = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        agencyId,
        name: cleanName,
        email: cleanEmail,
        passwordHash: bcrypt.hashSync(d.password, 12),
        role: d.role,
        status: 'Available' as const,
        team: sanitizeString(d.team),
        avatarInitials: cleanName.slice(0, 2).toUpperCase(),
        active: true,
        lastLogin: nowIso,
        canUploadAndDelete: false,
        credentialsUpdatedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      mockDb.users.push(newUser);
      agency.seatsUsed = mockDb.users.filter((u) => u.agencyId === agencyId && u.active).length;

      invoice.employeeId = newUser.id;
      if (!isPostpaid) invoice.status = 'paid';
      invoice.updatedAt = new Date().toISOString();

      saveDatabase();
      res.status(201).json({
        invoice,
        employee: { id: newUser.id, name: newUser.name, email: newUser.email, role: newUser.role, active: newUser.active },
      });
    },
  );

  router.post(
    '/admin/invoices/:id/retry-provision',
    authenticate,
    requireActiveSubscription,
    requireRole('Super Admin', 'Agency Admin', 'Admin'),
    (req: AuthedRequest, res) => {
      const actor = getActorContext(req);
      const invoice = mockDb.employeeInvoices.find((inv) => inv.id === req.params.id);
      if (!invoice) {
        res.status(404).json({ error: 'Invoice not found' });
        return;
      }
      if (actor.agencyId && invoice.agencyId !== actor.agencyId) {
        res.status(403).json({ error: 'Cross-agency invoice access denied' });
        return;
      }

      const existing = mockDb.users.find((u) => u.email.toLowerCase() === invoice.employeeEmail.toLowerCase());
      if (existing) {
        invoice.employeeId = existing.id;
        if (invoice.status === 'paid_pending_activation') invoice.status = 'paid';
        invoice.updatedAt = new Date().toISOString();
        saveDatabase();
        res.json({ invoice, employee: { id: existing.id, name: existing.name, email: existing.email, active: existing.active } });
        return;
      }

      const nowIso = new Date().toISOString();
      const newUser = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        agencyId: invoice.agencyId,
        name: invoice.employeeName,
        email: invoice.employeeEmail,
        passwordHash: bcrypt.hashSync('Agent@12345', 12),
        role: invoice.employeeRole,
        status: 'Available' as const,
        team: invoice.employeeTeam,
        avatarInitials: invoice.employeeName.slice(0, 2).toUpperCase(),
        active: true,
        lastLogin: nowIso,
        canUploadAndDelete: false,
        credentialsUpdatedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      mockDb.users.push(newUser);
      const agency = mockDb.agencies.find((a) => a.id === invoice.agencyId);
      if (agency) {
        agency.seatsUsed = mockDb.users.filter((u) => u.agencyId === invoice.agencyId && u.active).length;
      }
      invoice.employeeId = newUser.id;
      if (invoice.status === 'paid_pending_activation') invoice.status = 'paid';
      invoice.updatedAt = nowIso;
      saveDatabase();

      res.status(201).json({
        invoice,
        employee: { id: newUser.id, name: newUser.name, email: newUser.email, active: newUser.active },
      });
    },
  );

  return router;
}
