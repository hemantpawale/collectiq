import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Router } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { mockDb } from '../data/mockDb.ts';
import { saveDatabase } from '../data/persistence.ts';
import {
  authenticate,
  AuthedRequest,
  requireActiveSubscription,
  requireRole,
  sanitizeString,
} from '../middleware/auth.ts';
import { computePortfolioExpiryState, resolvePolicyRole } from '../services/allocationPolicy.ts';
import {
  checkAndConsumeExportRateLimit,
  streamFieldVisitsCsv,
  streamFieldVisitsXlsx,
  writeExportFileToPrivateStorage,
} from '../services/fieldWorkExport.ts';
import {
  buildSignedExportUrl,
  buildSignedPhotoUrl,
  CUSTOMER_FIELD_STATUS_META,
  CUSTOMER_FIELD_STATUS_VALUES,
  ensurePrivateStorageDirs,
  EXPORTS_STORAGE_DIR,
  filterFieldVisits,
  getAgencyFieldWorkSummary,
  haversineDistanceMeters,
  invalidateFieldWorkSummaryCache,
  maskPhoneLast4,
  PHOTOS_STORAGE_DIR,
  recordFieldAudit,
  signFieldResourceToken,
  stripExifFromImageBuffer,
  verifyFieldResourceToken,
} from '../services/fieldWorkStore.ts';
import { CustomerFieldStatus, FieldVisit, FieldVisitDetailUpdate, FieldVisitExportJob } from '../types.ts';

const SYNC_EXPORT_ROW_LIMIT = Number(process.env.FIELD_EXPORT_SYNC_LIMIT || 10_000);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const EDIT_WINDOW_MS = 24 * 3600_000;

// Daily employee submission rate limit (300/day)
const submissionBuckets = new Map<string, number[]>();
function checkEmployeeDailySubmissionLimit(employeeId: string, maxPerDay = 300): boolean {
  const now = Date.now();
  const dayAgo = now - 24 * 3600_000;
  const recent = (submissionBuckets.get(employeeId) || []).filter((t) => t > dayAgo);
  if (recent.length >= maxPerDay) return false;
  recent.push(now);
  submissionBuckets.set(employeeId, recent);
  return true;
}

function getActor(req: AuthedRequest) {
  const user = mockDb.users.find((u) => u.id === req.user?.sub);
  return {
    sub: req.user?.sub || '',
    role: user?.role || req.user?.role || 'Employee',
    name: user?.name || req.user?.name || 'User',
    agencyId: user ? user.agencyId : req.user?.agencyId ?? null,
    ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null,
  };
}

function toListItem(v: FieldVisit) {
  return {
    id: v.id,
    agencyId: v.agencyId,
    employeeId: v.employeeId,
    employeeName: v.employeeName,
    customerId: v.customerId,
    accountNumber: v.accountNumber,
    customerName: v.customerName,
    customerPhoneMasked: maskPhoneLast4(v.customerPhone),
    campaignId: v.campaignId,
    campaignName: v.campaignName,
    visitedAt: v.visitedAt,
    submittedAt: v.submittedAt,
    updatedAt: v.updatedAt,
    latitude: v.latitude,
    longitude: v.longitude,
    accuracyM: v.accuracyM,
    locationUnavailable: v.locationUnavailable,
    customerStatus: v.customerStatus,
    customerStatusReason: v.customerStatusReason,
    feedbackPreview: v.feedbackNotes.length > 80 ? `${v.feedbackNotes.slice(0, 77)}...` : v.feedbackNotes,
    ptpDate: v.ptpDate,
    ptpAmount: v.ptpAmount,
    hasPhoto: Boolean(v.photoId),
    photoThumbnailUrl: v.photoId ? buildSignedPhotoUrl(v.photoId, v.agencyId, 600) : null,
    changedFields: v.changedFields,
  };
}

function parseAgencyScope(req: AuthedRequest): { isAgencyOnly: boolean; agencyId: string | null } {
  const actor = getActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'SUPER_ADMIN') {
    const qAgency = typeof req.query.agency_id === 'string' && req.query.agency_id ? req.query.agency_id : null;
    return { isAgencyOnly: false, agencyId: qAgency };
  }
  return { isAgencyOnly: true, agencyId: actor.agencyId || 'ag-1' };
}

function requireAgencyOrSuperAdmin(req: AuthedRequest, res: express.Response): boolean {
  const actor = getActor(req);
  const roleKey = resolvePolicyRole(actor.role);
  if (roleKey === 'EMPLOYEE') {
    res.status(403).json({
      error: 'Employees cannot access the agency field feedback dashboard or exports.',
      code: 'FORBIDDEN_ROLE',
    });
    return false;
  }
  return true;
}

function slugifyAgencyName(agencyId: string | null): string {
  if (!agencyId) return 'all-agencies';
  const ag = mockDb.agencies.find((a) => a.id === agencyId);
  const base = (ag?.agencyName || agencyId).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return base || 'agency';
}

export function createFieldWorkRouter(io?: SocketIOServer): Router {
  const router = Router();

  // ── 1. EMPLOYEE: List assigned allocations for Visit Form ─────────────────
  router.get('/field-visits/my-allocations', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActor(req);
    const roleKey = resolvePolicyRole(actor.role);
    const items = mockDb.accounts
      .filter((acc) => {
        if (acc.deletedAt) return false;
        if (roleKey !== 'SUPER_ADMIN' && actor.agencyId && acc.agencyId !== actor.agencyId) return false;
        if (roleKey === 'EMPLOYEE') {
          const assigned =
            acc.agentId === actor.sub ||
            acc.fosId === actor.sub ||
            acc.agentName === actor.name ||
            acc.fosName === actor.name;
          if (!assigned) return false;
        }
        const pf = acc.portfolioId ? mockDb.portfolios.find((p) => p.id === acc.portfolioId) : undefined;
        if (pf && computePortfolioExpiryState(pf).isExpired && roleKey === 'EMPLOYEE') return false;
        return true;
      })
      .slice(0, 200)
      .map((a) => ({
        id: a.id,
        accountNumber: a.accountNumber,
        customerName: a.customerName,
        phone: a.phone,
        altPhone: a.altPhone || '',
        address: a.address || '',
        city: a.city || '',
        state: a.state || '',
        pincode: a.pincode || '',
        bucket: a.bucket,
        dpd: a.dpd,
        overdueAmount: a.overdueAmount,
        campaign: a.campaign || '',
        portfolioId: a.portfolioId || null,
        lastFieldStatus: a.lastFieldStatus || null,
        lastFieldStatusAt: a.lastFieldStatusAt || null,
      }));
    res.json({ allocations: items, statuses: CUSTOMER_FIELD_STATUS_META });
  });

  // ── 2. EMPLOYEE: Request pre-signed photo upload URL ─────────────────────
  router.post('/field-visits/photos/upload-url', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActor(req);
    const schema = z.object({
      mimeType: z.string(),
      sizeBytes: z.number().int().positive().max(MAX_PHOTO_BYTES),
      width: z.number().int().positive().optional(),
      height: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid photo metadata or file exceeds 5 MB limit.' });
      return;
    }
    const mime = parsed.data.mimeType.toLowerCase();
    if (!ALLOWED_PHOTO_MIMES.has(mime)) {
      res.status(400).json({ error: 'Only JPEG, PNG, and WebP photos are allowed.' });
      return;
    }

    const uploadId = crypto.randomUUID();
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const storageKey = `${uploadId}.${ext}`;
    const agencyId = actor.agencyId || 'ag-1';
    mockDb.fieldVisitPhotos.push({
      id: uploadId,
      visitId: null,
      agencyId,
      storageKey,
      mimeType: mime,
      sizeBytes: parsed.data.sizeBytes,
      width: parsed.data.width || null,
      height: parsed.data.height || null,
      uploadedBy: actor.sub,
      createdAt: new Date().toISOString(),
    });

    const uploadToken = signFieldResourceToken({
      kind: 'upload',
      resourceId: uploadId,
      agencyId,
      expMs: Date.now() + 5 * 60_000,
    });

    res.status(201).json({
      upload_id: uploadId,
      uploadId,
      uploadUrl: `/api/field-visits/photos/upload/${uploadId}?token=${encodeURIComponent(uploadToken)}`,
      method: 'PUT',
      maxBytes: MAX_PHOTO_BYTES,
    });
  });

  // ── 3. EMPLOYEE: Upload photo bytes (strips EXIF GPS metadata) ───────────
  router.put(
    '/field-visits/photos/upload/:uploadId',
    authenticate,
    express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }),
    (req: AuthedRequest, res) => {
      const actor = getActor(req);
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const verified = token ? verifyFieldResourceToken(token, 'upload') : null;
      if (token && (!verified || verified.resourceId !== req.params.uploadId)) {
        res.status(403).json({ error: 'Invalid or expired upload URL.' });
        return;
      }

      const photo = mockDb.fieldVisitPhotos.find(
        (p) => p.id === req.params.uploadId && p.uploadedBy === actor.sub,
      );
      if (!photo) {
        res.status(404).json({ error: 'Upload slot not found.' });
        return;
      }

      let rawBuf: Buffer;
      if (Buffer.isBuffer(req.body)) {
        rawBuf = req.body;
      } else if (typeof req.body?.dataBase64 === 'string') {
        const b64 = req.body.dataBase64.replace(/^data:image\/\w+;base64,/, '');
        rawBuf = Buffer.from(b64, 'base64');
      } else {
        res.status(400).json({ error: 'Missing image binary payload.' });
        return;
      }

      if (rawBuf.length === 0 || rawBuf.length > MAX_PHOTO_BYTES) {
        res.status(400).json({ error: 'Photo size must be between 1 byte and 5 MB.' });
        return;
      }

      const cleanBuf = stripExifFromImageBuffer(rawBuf, photo.mimeType);
      ensurePrivateStorageDirs();
      fs.writeFileSync(path.join(PHOTOS_STORAGE_DIR, photo.storageKey), cleanBuf);
      photo.sizeBytes = cleanBuf.length;
      saveDatabase();
      res.json({ ok: true, uploadId: photo.id, sizeBytes: photo.sizeBytes, exifStripped: true });
    },
  );

  // ── 4. SIGNED PHOTO READ ENDPOINT (10m drawer / 24h export) ──────────────
  router.get('/field-visits/photos/file/:token', (req, res) => {
    const verified = verifyFieldResourceToken(req.params.token, 'photo');
    if (!verified) {
      res.status(403).json({ error: 'Photo link expired or invalid.' });
      return;
    }
    const photo = mockDb.fieldVisitPhotos.find(
      (p) => p.id === verified.resourceId && p.agencyId === verified.agencyId,
    );
    if (!photo) {
      res.status(404).json({ error: 'Photo not found.' });
      return;
    }
    const filePath = path.join(PHOTOS_STORAGE_DIR, photo.storageKey);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Photo file not found in private storage.' });
      return;
    }
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(filePath);
  });

  // ── 5. EMPLOYEE: Submit Field Visit Feedback ─────────────────────────────
  const detailUpdateSchema = z.object({
    field_name: z.enum(['customerName', 'phone', 'altPhone', 'address', 'city', 'state', 'pincode']),
    new_value: z.string().max(240),
  });

  const createVisitSchema = z.object({
    customer_id: z.string().min(1),
    visited_at: z.string().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    accuracy_m: z.number().nonnegative().nullable().optional(),
    location_unavailable: z.boolean().optional(),
    customer_status: z.enum(CUSTOMER_FIELD_STATUS_VALUES as [CustomerFieldStatus, ...CustomerFieldStatus[]]),
    customer_status_reason: z.string().max(500).nullable().optional(),
    feedback_notes: z.string().trim().min(10, 'Feedback notes must be at least 10 characters').max(2000),
    ptp_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    ptp_amount: z.number().nonnegative().nullable().optional(),
    photo_upload_id: z.string().nullable().optional(),
    customer_detail_updates: z.array(detailUpdateSchema).optional(),
    idempotency_key: z.string().max(120).nullable().optional(),
  });

  router.post('/field-visits', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActor(req);
    const roleKey = resolvePolicyRole(actor.role);
    if (!checkEmployeeDailySubmissionLimit(actor.sub)) {
      res.status(429).json({ error: 'Daily field submission limit (300/day) reached.' });
      return;
    }

    const parsed = createVisitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid field visit payload' });
      return;
    }
    const d = parsed.data;

    if (d.idempotency_key) {
      const existing = mockDb.fieldVisits.find(
        (v) => v.employeeId === actor.sub && v.idempotencyKey === d.idempotency_key && !v.isDeleted,
      );
      if (existing) {
        res.status(200).json({ visit: toListItem(existing), deduplicated: true });
        return;
      }
    }

    if (d.customer_status === 'PROMISE_TO_PAY') {
      const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      if (!d.ptp_date || d.ptp_date < todayIst) {
        res.status(400).json({ error: 'A valid future PTP date is required when status is PROMISE_TO_PAY.' });
        return;
      }
    }

    const acc = mockDb.accounts.find((a) => a.id === d.customer_id && !a.deletedAt);
    if (!acc) {
      res.status(404).json({ error: 'Customer account not found.' });
      return;
    }
    if (roleKey !== 'SUPER_ADMIN' && actor.agencyId && acc.agencyId !== actor.agencyId) {
      res.status(404).json({ error: 'Customer account not found.' });
      return;
    }
    if (roleKey === 'EMPLOYEE') {
      const assigned =
        acc.agentId === actor.sub ||
        acc.fosId === actor.sub ||
        acc.agentName === actor.name ||
        acc.fosName === actor.name;
      if (!assigned) {
        res.status(403).json({ error: 'You can only submit field feedback for accounts allocated to you.' });
        return;
      }
    }

    let photoId: string | null = null;
    let photoStorageKey: string | null = null;
    if (d.photo_upload_id) {
      const photo = mockDb.fieldVisitPhotos.find(
        (p) => p.id === d.photo_upload_id && p.uploadedBy === actor.sub,
      );
      if (!photo) {
        res.status(400).json({ error: 'Uploaded photo ID not found.' });
        return;
      }
      photoId = photo.id;
      photoStorageKey = photo.storageKey;
    }

    const nowIso = new Date().toISOString();
    const visitId = crypto.randomUUID();
    const visitedAt = d.visited_at && !Number.isNaN(Date.parse(d.visited_at)) ? new Date(d.visited_at).toISOString() : nowIso;
    const agencyId = acc.agencyId || actor.agencyId || 'ag-1';

    const snapshot = {
      customerName: acc.customerName,
      accountNumber: acc.accountNumber,
      phone: acc.phone,
      altPhone: acc.altPhone || '',
      address: acc.address || '',
      city: acc.city || '',
      state: acc.state || '',
      pincode: acc.pincode || '',
      bucket: acc.bucket,
      dpd: acc.dpd,
      overdueAmount: acc.overdueAmount,
      campaign: acc.campaign || '',
      lat: acc.lat ?? null,
      lng: acc.lng ?? null,
    };

    const changedFields: string[] = [];
    for (const upd of d.customer_detail_updates || []) {
      const cleanNew = sanitizeString(upd.new_value);
      const oldVal = String((acc as unknown as Record<string, unknown>)[upd.field_name] ?? '');
      if (cleanNew !== oldVal) {
        const entry: FieldVisitDetailUpdate = {
          id: crypto.randomUUID(),
          visitId,
          fieldName: upd.field_name,
          oldValue: oldVal,
          newValue: cleanNew,
          createdAt: nowIso,
        };
        mockDb.fieldVisitDetailUpdates.push(entry);
        (acc as unknown as Record<string, unknown>)[upd.field_name] = cleanNew;
        changedFields.push(upd.field_name);
      }
    }

    const visit: FieldVisit = {
      id: visitId,
      agencyId,
      employeeId: actor.sub,
      employeeName: actor.name,
      customerId: acc.id,
      accountNumber: acc.accountNumber,
      customerName: acc.customerName,
      customerPhone: acc.phone,
      campaignId: acc.portfolioId || null,
      campaignName: acc.campaign || 'General',
      visitedAt,
      submittedAt: nowIso,
      updatedAt: nowIso,
      latitude: d.latitude ?? null,
      longitude: d.longitude ?? null,
      accuracyM: d.accuracy_m ?? null,
      locationUnavailable: Boolean(d.location_unavailable || d.latitude === null || d.latitude === undefined),
      customerStatus: d.customer_status,
      customerStatusReason: d.customer_status_reason ? sanitizeString(d.customer_status_reason) : null,
      feedbackNotes: sanitizeString(d.feedback_notes),
      ptpDate: d.customer_status === 'PROMISE_TO_PAY' ? d.ptp_date || null : null,
      ptpAmount: d.customer_status === 'PROMISE_TO_PAY' ? d.ptp_amount ?? null : null,
      photoId,
      photoStorageKey,
      customerSnapshot: snapshot,
      changedFields,
      idempotencyKey: d.idempotency_key || null,
      isDeleted: false,
    };

    mockDb.fieldVisits.unshift(visit);
    if (photoId) {
      const pObj = mockDb.fieldVisitPhotos.find((p) => p.id === photoId);
      if (pObj) pObj.visitId = visitId;
    }

    // Denormalize latest field status onto customer account
    acc.lastFieldStatus = d.customer_status;
    acc.lastFieldStatusAt = visitedAt;
    acc.lastFieldVisitId = visitId;
    acc.lastContactedAt = nowIso;
    if (d.customer_status === 'PROMISE_TO_PAY' && d.ptp_amount) {
      acc.ptpAmount = d.ptp_amount;
    }
    if (d.customer_status === 'PROMISE_TO_PAY' && d.ptp_date) {
      acc.nextFollowUpAt = d.ptp_date;
    }
    acc.updatedAt = nowIso;

    invalidateFieldWorkSummaryCache(agencyId);
    recordFieldAudit({
      userId: actor.sub,
      userName: actor.name,
      role: actor.role,
      agencyId,
      action: 'field_visit_created',
      entity: 'field_visit',
      entityId: visitId,
      ip: actor.ip,
      detailsJson: { customerId: acc.id, status: d.customer_status, changedFields },
    });
    saveDatabase();
    io?.emit('field-visit:created', { agencyId, visitId });

    res.status(201).json({ visit: toListItem(visit) });
  });

  // ── 6. EMPLOYEE: Edit own Field Visit within 24h window ──────────────────
  const patchVisitSchema = z.object({
    customer_status: z.enum(CUSTOMER_FIELD_STATUS_VALUES as [CustomerFieldStatus, ...CustomerFieldStatus[]]).optional(),
    customer_status_reason: z.string().max(500).nullable().optional(),
    feedback_notes: z.string().trim().min(10).max(2000).optional(),
    ptp_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    ptp_amount: z.number().nonnegative().nullable().optional(),
  });

  router.patch('/field-visits/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    const actor = getActor(req);
    const visit = mockDb.fieldVisits.find((v) => v.id === req.params.id && !v.isDeleted);
    if (!visit) {
      res.status(404).json({ error: 'Field visit not found.' });
      return;
    }
    if (visit.employeeId !== actor.sub) {
      res.status(403).json({ error: 'Only the submitting employee can edit this field visit.' });
      return;
    }
    if (Date.now() - new Date(visit.submittedAt).getTime() > EDIT_WINDOW_MS) {
      res.status(403).json({ error: 'The 24-hour edit window for this field visit has expired.' });
      return;
    }
    const parsed = patchVisitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload' });
      return;
    }
    const d = parsed.data;
    if (d.customer_status) visit.customerStatus = d.customer_status;
    if (d.customer_status_reason !== undefined) {
      visit.customerStatusReason = d.customer_status_reason ? sanitizeString(d.customer_status_reason) : null;
    }
    if (d.feedback_notes) visit.feedbackNotes = sanitizeString(d.feedback_notes);
    if (d.ptp_date !== undefined) visit.ptpDate = d.ptp_date;
    if (d.ptp_amount !== undefined) visit.ptpAmount = d.ptp_amount;
    visit.updatedAt = new Date().toISOString();

    const acc = mockDb.accounts.find((a) => a.id === visit.customerId);
    if (acc && acc.lastFieldVisitId === visit.id) {
      acc.lastFieldStatus = visit.customerStatus;
      acc.updatedAt = visit.updatedAt;
    }

    invalidateFieldWorkSummaryCache(visit.agencyId);
    recordFieldAudit({
      userId: actor.sub,
      userName: actor.name,
      role: actor.role,
      agencyId: visit.agencyId,
      action: 'field_visit_updated',
      entity: 'field_visit',
      entityId: visit.id,
      ip: actor.ip,
    });
    saveDatabase();
    res.json({ visit: toListItem(visit) });
  });

  // ── 7. AGENCY: List Field Visits (Paginated & Filterable) ────────────────
  router.get('/agency/field-visits', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const { agencyId } = parseAgencyScope(req);
    const q = req.query;

    const employeeIds =
      typeof q.employee_id === 'string' && q.employee_id
        ? q.employee_id.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
    const customerStatuses =
      typeof q.customer_status === 'string' && q.customer_status
        ? (q.customer_status.split(',').map((s) => s.trim()).filter(Boolean) as CustomerFieldStatus[])
        : undefined;
    const hasPhoto =
      q.has_photo === 'true' ? true : q.has_photo === 'false' ? false : undefined;

    const filtered = filterFieldVisits({
      agencyId,
      from: typeof q.from === 'string' && q.from ? q.from : undefined,
      to: typeof q.to === 'string' && q.to ? q.to : undefined,
      employeeIds,
      campaignId: typeof q.campaign_id === 'string' && q.campaign_id ? q.campaign_id : undefined,
      customerStatuses,
      hasPhoto,
      search: typeof q.search === 'string' ? q.search : undefined,
      sort: typeof q.sort === 'string' ? q.sort : 'visited_at:desc',
    });

    const pageSize = Math.min(100, Math.max(1, Number(q.page_size) || 20));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(totalPages, Math.max(1, Number(q.page) || 1));
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map(toListItem);

    const employees = mockDb.users
      .filter((u) => u.active && (!agencyId || u.agencyId === agencyId))
      .map((u) => ({ id: u.id, name: u.name, role: u.role }));
    const campaigns = mockDb.portfolios
      .filter((p) => !p.deletedAt && (!agencyId || p.agencyId === agencyId))
      .map((p) => ({ id: p.id, name: p.name }));

    res.json({
      items,
      total,
      page,
      pageSize,
      totalPages,
      employees,
      campaigns,
      statuses: CUSTOMER_FIELD_STATUS_META,
    });
  });

  // ── 8. AGENCY: Export Field Visits (CSV or XLSX, Sync <=10k / Async >10k)
  router.get('/agency/field-visits/export', authenticate, requireActiveSubscription, async (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const actor = getActor(req);
    const { agencyId } = parseAgencyScope(req);

    const rate = checkAndConsumeExportRateLimit(actor.sub, 10);
    if (!rate.allowed) {
      res.status(429).json({
        error: `You've reached the export limit. Try again in ${rate.retryAfterMinutes} minute(s).`,
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterMinutes: rate.retryAfterMinutes,
      });
      return;
    }

    const q = req.query;
    const format = q.format === 'xlsx' ? 'xlsx' : 'csv';
    const employeeIds =
      typeof q.employee_id === 'string' && q.employee_id
        ? q.employee_id.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
    const customerStatuses =
      typeof q.customer_status === 'string' && q.customer_status
        ? (q.customer_status.split(',').map((s) => s.trim()).filter(Boolean) as CustomerFieldStatus[])
        : undefined;
    const hasPhoto =
      q.has_photo === 'true' ? true : q.has_photo === 'false' ? false : undefined;

    const filtersObj = {
      agencyId,
      from: typeof q.from === 'string' && q.from ? q.from : undefined,
      to: typeof q.to === 'string' && q.to ? q.to : undefined,
      employeeIds,
      campaignId: typeof q.campaign_id === 'string' && q.campaign_id ? q.campaign_id : undefined,
      customerStatuses,
      hasPhoto,
      search: typeof q.search === 'string' ? q.search : undefined,
      sort: typeof q.sort === 'string' ? q.sort : 'visited_at:desc',
    };

    const visits = filterFieldVisits(filtersObj);
    if (visits.length === 0) {
      res.status(400).json({
        error: "No rows match the current filters, so there's nothing to export.",
        code: 'NO_ROWS_TO_EXPORT',
      });
      return;
    }

    const includeUnmaskedPhone = q.include_unmasked_phone === 'true';
    if (includeUnmaskedPhone) {
      recordFieldAudit({
        userId: actor.sub,
        userName: actor.name,
        role: actor.role,
        agencyId,
        action: 'field_visit_export_unmasked_phones',
        entity: 'field_visit_export',
        entityId: actor.sub,
        ip: actor.ip,
        detailsJson: { rowCount: visits.length },
      });
    }

    const slug = slugifyAgencyName(agencyId);
    const fromLabel = filtersObj.from || 'all';
    const toLabel = filtersObj.to || new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const fileName = `field-visits_${slug}_${fromLabel}_${toLabel}.${format}`;
    const filtersSummary = [
      filtersObj.from || filtersObj.to ? `${fromLabel}..${toLabel}` : 'All dates',
      customerStatuses?.length ? customerStatuses.join(',') : null,
      hasPhoto === true ? 'With photo' : hasPhoto === false ? 'No photo' : null,
      filtersObj.search ? `Search: ${filtersObj.search}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const jobId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const rowCtx = { includePhotoUrls: true, includeUnmaskedPhone, baseUrl };

    const syncLimit =
      q._test_sync_limit !== undefined && !Number.isNaN(Number(q._test_sync_limit))
        ? Number(q._test_sync_limit)
        : SYNC_EXPORT_ROW_LIMIT;

    recordFieldAudit({
      userId: actor.sub,
      userName: actor.name,
      role: actor.role,
      agencyId,
      action: 'field_visits_exported',
      entity: 'field_visit_export',
      entityId: jobId,
      ip: actor.ip,
      detailsJson: { format, rowCount: visits.length, filters: filtersObj },
    });

    if (visits.length > syncLimit) {
      const storageKey = `${jobId}.${format}`;
      const job: FieldVisitExportJob = {
        id: jobId,
        agencyId: agencyId || 'ag-1',
        requestedBy: actor.sub,
        requestedByName: actor.name,
        format,
        filtersJson: filtersObj as unknown as Record<string, unknown>,
        filtersSummary,
        rowCount: visits.length,
        status: 'processing',
        storageKey,
        fileName,
        errorMessage: null,
        expiresAt,
        createdAt: nowIso,
      };
      mockDb.fieldVisitExportJobs.unshift(job);
      saveDatabase();

      void writeExportFileToPrivateStorage(visits, format, storageKey, rowCtx)
        .then(() => {
          job.status = 'ready';
          saveDatabase();
        })
        .catch((err) => {
          job.status = 'failed';
          job.errorMessage = err instanceof Error ? err.message : 'Export failed';
          saveDatabase();
        });

      res.status(202).json({
        job_id: jobId,
        jobId,
        status: 'processing',
        rowCount: visits.length,
        fileName,
      });
      return;
    }

    // Sync streaming export (<= 10,000 rows) + save 7-day history record
    const storageKey = `${jobId}.${format}`;
    const job: FieldVisitExportJob = {
      id: jobId,
      agencyId: agencyId || 'ag-1',
      requestedBy: actor.sub,
      requestedByName: actor.name,
      format,
      filtersJson: filtersObj as unknown as Record<string, unknown>,
      filtersSummary,
      rowCount: visits.length,
      status: 'ready',
      storageKey,
      fileName,
      errorMessage: null,
      expiresAt,
      createdAt: nowIso,
    };
    mockDb.fieldVisitExportJobs.unshift(job);
    void writeExportFileToPrivateStorage(visits, format, storageKey, rowCtx).catch(() => undefined);
    saveDatabase();

    res.setHeader(
      'Content-Type',
      format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');

    if (format === 'csv') {
      await streamFieldVisitsCsv(visits, res, rowCtx);
      res.end();
    } else {
      await streamFieldVisitsXlsx(visits, res, rowCtx);
    }
  });

  // ── 9. AGENCY: Exports Panel List / Poll / Signed Download ───────────────
  router.get('/agency/exports', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const { agencyId } = parseAgencyScope(req);
    const nowIso = new Date().toISOString();
    const list = mockDb.fieldVisitExportJobs
      .filter((j) => (!agencyId || j.agencyId === agencyId) && j.expiresAt > nowIso)
      .slice(0, 30)
      .map((j) => ({
        id: j.id,
        agencyId: j.agencyId,
        requestedBy: j.requestedBy,
        requestedByName: j.requestedByName,
        format: j.format,
        filtersSummary: j.filtersSummary,
        rowCount: j.rowCount,
        status: j.status,
        fileName: j.fileName,
        errorMessage: j.errorMessage,
        expiresAt: j.expiresAt,
        createdAt: j.createdAt,
        downloadUrl: j.status === 'ready' ? buildSignedExportUrl(j.id, j.agencyId, 900) : null,
      }));
    res.json({ exports: list });
  });

  router.get('/agency/exports/:job_id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const { agencyId } = parseAgencyScope(req);
    const job = mockDb.fieldVisitExportJobs.find(
      (j) => j.id === req.params.job_id && (!agencyId || j.agencyId === agencyId),
    );
    if (!job) {
      res.status(404).json({ error: 'Export job not found.' });
      return;
    }
    res.json({
      job: {
        ...job,
        downloadUrl: job.status === 'ready' ? buildSignedExportUrl(job.id, job.agencyId, 900) : null,
      },
    });
  });

  router.get('/agency/exports/:job_id/download', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const verified = token ? verifyFieldResourceToken(token, 'export') : null;
    if (!verified || verified.resourceId !== req.params.job_id) {
      res.status(403).json({ error: 'Download link expired or invalid.' });
      return;
    }
    const job = mockDb.fieldVisitExportJobs.find(
      (j) => j.id === verified.resourceId && j.agencyId === verified.agencyId,
    );
    if (!job || !job.storageKey) {
      res.status(404).json({ error: 'Export file not found.' });
      return;
    }
    const filePath = path.join(EXPORTS_STORAGE_DIR, job.storageKey);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Export file expired or missing.' });
      return;
    }
    res.setHeader(
      'Content-Type',
      job.format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${job.fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
  });

  // ── 10. AGENCY: Field Work Summary (60s cached) ──────────────────────────
  router.get('/agency/field-work/summary', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const { agencyId } = parseAgencyScope(req);
    res.json({ summary: getAgencyFieldWorkSummary(agencyId) });
  });

  // ── 11. AGENCY: Single Visit Detail (404 on cross-agency) ────────────────
  router.get('/agency/field-visits/:id', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const actor = getActor(req);
    const { agencyId } = parseAgencyScope(req);
    const visit = mockDb.fieldVisits.find(
      (v) => v.id === req.params.id && !v.isDeleted && (!agencyId || v.agencyId === agencyId),
    );
    if (!visit) {
      res.status(404).json({ error: 'Field visit not found.' });
      return;
    }

    const detailUpdates = mockDb.fieldVisitDetailUpdates.filter((u) => u.visitId === visit.id);
    const history = mockDb.fieldVisits
      .filter((v) => !v.isDeleted && v.customerId === visit.customerId && v.agencyId === visit.agencyId)
      .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))
      .map(toListItem);

    let distanceFromCustomerM: number | null = null;
    if (
      typeof visit.latitude === 'number' &&
      typeof visit.longitude === 'number' &&
      typeof visit.customerSnapshot.lat === 'number' &&
      typeof visit.customerSnapshot.lng === 'number'
    ) {
      distanceFromCustomerM = haversineDistanceMeters(
        visit.latitude,
        visit.longitude,
        visit.customerSnapshot.lat,
        visit.customerSnapshot.lng,
      );
    }

    recordFieldAudit({
      userId: actor.sub,
      userName: actor.name,
      role: actor.role,
      agencyId: visit.agencyId,
      action: 'field_visit_viewed',
      entity: 'field_visit',
      entityId: visit.id,
      ip: actor.ip,
    });

    res.json({
      visit: {
        ...toListItem(visit),
        feedbackNotes: visit.feedbackNotes,
        photoUrl: visit.photoId ? buildSignedPhotoUrl(visit.photoId, visit.agencyId, 600) : null,
        customerSnapshot: {
          ...visit.customerSnapshot,
          phone: maskPhoneLast4(visit.customerSnapshot.phone),
          altPhone: visit.customerSnapshot.altPhone ? maskPhoneLast4(visit.customerSnapshot.altPhone) : '',
        },
        detailUpdates,
        distanceFromCustomerM,
        distanceAlert: distanceFromCustomerM !== null && distanceFromCustomerM > 500,
        history,
      },
    });
  });

  // ── 12. AGENCY: Reveal Unmasked Phone (audited) ──────────────────────────
  router.post('/agency/field-visits/:id/reveal-phone', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const actor = getActor(req);
    const { agencyId } = parseAgencyScope(req);
    const visit = mockDb.fieldVisits.find(
      (v) => v.id === req.params.id && !v.isDeleted && (!agencyId || v.agencyId === agencyId),
    );
    if (!visit) {
      res.status(404).json({ error: 'Field visit not found.' });
      return;
    }

    recordFieldAudit({
      userId: actor.sub,
      userName: actor.name,
      role: actor.role,
      agencyId: visit.agencyId,
      action: 'field_visit_phone_revealed',
      entity: 'field_visit',
      entityId: visit.id,
      ip: actor.ip,
      detailsJson: { customerId: visit.customerId },
    });
    res.json({
      phone: visit.customerSnapshot.phone || visit.customerPhone,
      altPhone: visit.customerSnapshot.altPhone || '',
    });
  });

  // ── 13. AGENCY: Customer Field Visit History ─────────────────────────────
  router.get('/agency/customers/:id/field-history', authenticate, requireActiveSubscription, (req: AuthedRequest, res) => {
    if (!requireAgencyOrSuperAdmin(req, res)) return;
    const { agencyId } = parseAgencyScope(req);
    const acc = mockDb.accounts.find(
      (a) => a.id === req.params.id && !a.deletedAt && (!agencyId || a.agencyId === agencyId),
    );
    if (!acc) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const visits = mockDb.fieldVisits
      .filter((v) => !v.isDeleted && v.customerId === acc.id && (!agencyId || v.agencyId === agencyId))
      .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))
      .map((v) => ({
        ...toListItem(v),
        feedbackNotes: v.feedbackNotes,
        detailUpdates: mockDb.fieldVisitDetailUpdates.filter((u) => u.visitId === v.id),
      }));

    res.json({
      customer: {
        id: acc.id,
        accountNumber: acc.accountNumber,
        customerName: acc.customerName,
        phoneMasked: maskPhoneLast4(acc.phone),
        lastFieldStatus: acc.lastFieldStatus || null,
        lastFieldStatusAt: acc.lastFieldStatusAt || null,
      },
      visits,
    });
  });

  // ── 14. SUPER ADMIN: Non-destructive Demo Seed (3 agencies, 10 emps, 200+ visits)
  router.post('/agency/field-work/seed-demo', authenticate, requireRole('Super Admin'), (_req, res) => {
    const result = seedFieldWorkDemoData();
    saveDatabase();
    res.json({ ok: true, ...result });
  });

  // ── 15. OPENAPI / SWAGGER SPEC ───────────────────────────────────────────
  router.get('/docs/field-work.json', (_req, res) => {
    res.json({
      openapi: '3.0.3',
      info: {
        title: 'Solvance Field Work & Visit Feedback API',
        version: '1.0.0',
      },
      paths: {
        '/api/field-visits': {
          post: { summary: 'Employee submits field visit feedback + optional photo & customer detail updates' },
        },
        '/api/field-visits/{id}': {
          patch: { summary: 'Owning employee edits field visit within 24 hours' },
        },
        '/api/field-visits/photos/upload-url': {
          post: { summary: 'Generate pre-signed photo upload URL (max 5 MB, jpeg/png/webp)' },
        },
        '/api/agency/field-visits': {
          get: { summary: 'Agency paginated list of field visits with filters (403 for employees)' },
        },
        '/api/agency/field-visits/{id}': {
          get: { summary: 'Agency full field visit detail + before/after diffs + signed photo URL (404 cross-agency)' },
        },
        '/api/agency/field-work/summary': {
          get: { summary: 'Agency summary KPIs cached for 60 seconds' },
        },
        '/api/agency/customers/{id}/field-history': {
          get: { summary: 'Chronological field visit timeline for a customer' },
        },
        '/api/agency/field-visits/export': {
          get: { summary: 'Streaming CSV (UTF-8 BOM) or XLSX export (sync <=10k rows, async 202 >10k rows, 10/hr rate limit)' },
        },
        '/api/agency/exports/{job_id}': {
          get: { summary: 'Poll async export job status and retrieve 15-minute signed download URL' },
        },
      },
    });
  });

  return router;
}

export function seedFieldWorkDemoData(): { agenciesAdded: number; employeesAdded: number; visitsAdded: number } {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  let agenciesAdded = 0;
  let employeesAdded = 0;
  let visitsAdded = 0;

  const demoAgencies = [
    { id: 'ag-fw-1', name: 'Apex Field Recovery', email: 'apex@solvance.demo' },
    { id: 'ag-fw-2', name: 'Zenith Collections', email: 'zenith@solvance.demo' },
    { id: 'ag-fw-3', name: 'Vanguard Field Ops', email: 'vanguard@solvance.demo' },
  ];

  for (const ag of demoAgencies) {
    if (!mockDb.agencies.some((a) => a.id === ag.id)) {
      mockDb.agencies.push({
        id: ag.id,
        agencyName: ag.name,
        contactEmail: ag.email,
        contactPhone: '+919800001000',
        maxSeats: 25,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      agenciesAdded += 1;
    }
  }

  const empIds: { id: string; name: string; agencyId: string }[] = [];
  for (let i = 0; i < 10; i += 1) {
    const ag = demoAgencies[i % 3];
    const id = `usr-fw-emp-${i + 1}`;
    const name = `FOS Officer ${i + 1}`;
    empIds.push({ id, name, agencyId: ag.id });
    if (!mockDb.users.some((u) => u.id === id)) {
      mockDb.users.push({
        id,
        agencyId: ag.id,
        name,
        email: `fos${i + 1}@solvance.demo`,
        passwordHash: '$2a$10$demo',
        role: 'FOS',
        status: 'Available',
        team: 'Field Ops',
        avatarInitials: `F${i + 1}`,
        active: true,
        lastLogin: nowIso,
        hasCompletedOnboarding: true,
      });
      employeesAdded += 1;
    }
  }

  // Ensure a sample 1x1 PNG exists in private storage for seeded photo visits
  ensurePrivateStorageDirs();
  const samplePng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  for (let vIdx = 0; vIdx < 210; vIdx += 1) {
    const visitId = `00000000-0000-4000-8000-${String(vIdx + 1).padStart(12, '0')}`;
    if (mockDb.fieldVisits.some((v) => v.id === visitId)) continue;
    const emp = empIds[vIdx % empIds.length];
    const custId = `acc-fw-${(vIdx % 40) + 1}`;
    const accNo = `FW-LN-${1000 + (vIdx % 40)}`;
    const status = CUSTOMER_FIELD_STATUS_VALUES[vIdx % CUSTOMER_FIELD_STATUS_VALUES.length];
    const visitedIso = new Date(now - (vIdx % 14) * 3600_000 * 6).toISOString();

    if (!mockDb.accounts.some((a) => a.id === custId)) {
      mockDb.accounts.push({
        id: custId,
        agencyId: emp.agencyId,
        accountNumber: accNo,
        customerName: `Field Customer ${(vIdx % 40) + 1}`,
        crNumber: `CR-FW-${vIdx}`,
        phone: `+91982200${String(1000 + vIdx).slice(-4)}`,
        altPhone: '',
        email: '',
        address: `${10 + (vIdx % 50)} MG Road`,
        city: 'Pune',
        state: 'Maharashtra',
        source: 'Field Seed',
        campaign: 'Retail PL Field',
        group: 'Standard',
        bucket: '61-90',
        tcl: 'Standard',
        fosId: emp.id,
        fosName: emp.name,
        agentId: emp.id,
        agentName: emp.name,
        principalAmount: 180000,
        overdueAmount: 35000,
        ptpAmount: status === 'PROMISE_TO_PAY' ? 15000 : 0,
        dpd: 72,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '3-6M',
        allocationDate: visitedIso.slice(0, 10),
        lastContactedAt: visitedIso,
        nextFollowUpAt: '',
        lastFieldStatus: status,
        lastFieldStatusAt: visitedIso,
        lastFieldVisitId: visitId,
        status: 'Active',
      });
    }

    let photoId: string | null = null;
    let photoStorageKey: string | null = null;
    if (vIdx % 3 === 0) {
      photoId = `11111111-1111-4111-8111-${String(vIdx + 1).padStart(12, '0')}`;
      photoStorageKey = `${photoId}.png`;
      fs.writeFileSync(path.join(PHOTOS_STORAGE_DIR, photoStorageKey), samplePng);
      if (!mockDb.fieldVisitPhotos.some((p) => p.id === photoId)) {
        mockDb.fieldVisitPhotos.push({
          id: photoId,
          visitId,
          agencyId: emp.agencyId,
          storageKey: photoStorageKey,
          mimeType: 'image/png',
          sizeBytes: samplePng.length,
          width: 1,
          height: 1,
          uploadedBy: emp.id,
          createdAt: visitedIso,
        });
      }
    }

    mockDb.fieldVisits.push({
      id: visitId,
      agencyId: emp.agencyId,
      employeeId: emp.id,
      employeeName: emp.name,
      customerId: custId,
      accountNumber: accNo,
      customerName: `Field Customer ${(vIdx % 40) + 1}`,
      customerPhone: `+91982200${String(1000 + vIdx).slice(-4)}`,
      campaignId: null,
      campaignName: 'Retail PL Field',
      visitedAt: visitedIso,
      submittedAt: visitedIso,
      updatedAt: visitedIso,
      latitude: 18.5204 + (vIdx % 10) * 0.005,
      longitude: 73.8567 + (vIdx % 10) * 0.005,
      accuracyM: 12,
      locationUnavailable: false,
      customerStatus: status,
      customerStatusReason: status === 'OTHER' ? 'Customer requested follow-up next week' : null,
      feedbackNotes: `Visited borrower residence; status recorded as ${status} during field verification.`,
      ptpDate: status === 'PROMISE_TO_PAY' ? new Date(now + 3 * 86400_000).toISOString().slice(0, 10) : null,
      ptpAmount: status === 'PROMISE_TO_PAY' ? 15000 : null,
      photoId,
      photoStorageKey,
      customerSnapshot: {
        customerName: `Field Customer ${(vIdx % 40) + 1}`,
        accountNumber: accNo,
        phone: `+91982200${String(1000 + vIdx).slice(-4)}`,
        address: `${10 + (vIdx % 50)} MG Road`,
        city: 'Pune',
        state: 'Maharashtra',
        bucket: '61-90',
        dpd: 72,
        overdueAmount: 35000,
        campaign: 'Retail PL Field',
        lat: 18.5204,
        lng: 73.8567,
      },
      changedFields: [],
      isDeleted: false,
    });
    visitsAdded += 1;
  }

  invalidateFieldWorkSummaryCache();
  return { agenciesAdded, employeesAdded, visitsAdded };
}
