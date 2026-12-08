import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET, sanitizeString } from '../middleware/auth.ts';
import { CustomerFieldStatus, FieldVisit, FieldWorkSummary } from '../types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PRIVATE_STORAGE_ROOT = process.env.FIELD_PRIVATE_STORAGE_DIR
  ? path.resolve(process.env.FIELD_PRIVATE_STORAGE_DIR)
  : path.resolve(__dirname, '../../data/private-field-storage');

export const PHOTOS_STORAGE_DIR = path.join(PRIVATE_STORAGE_ROOT, 'photos');
export const EXPORTS_STORAGE_DIR = path.join(PRIVATE_STORAGE_ROOT, 'exports');

export const CUSTOMER_FIELD_STATUS_VALUES: CustomerFieldStatus[] = [
  'CONTACTED',
  'PROMISE_TO_PAY',
  'PARTIAL_PAYMENT_MADE',
  'PAID_IN_FULL',
  'REFUSED',
  'NOT_AVAILABLE',
  'WRONG_ADDRESS',
  'DISPUTE',
  'OTHER',
];

export const CUSTOMER_FIELD_STATUS_META: Record<
  CustomerFieldStatus,
  { label: string; badgeVariant: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral' }
> = {
  CONTACTED: { label: 'Contacted', badgeVariant: 'info' },
  PROMISE_TO_PAY: { label: 'Promise to Pay', badgeVariant: 'primary' },
  PARTIAL_PAYMENT_MADE: { label: 'Partial Payment Made', badgeVariant: 'warning' },
  PAID_IN_FULL: { label: 'Paid in Full', badgeVariant: 'success' },
  REFUSED: { label: 'Refused', badgeVariant: 'danger' },
  NOT_AVAILABLE: { label: 'Not Available / Locked', badgeVariant: 'neutral' },
  WRONG_ADDRESS: { label: 'Wrong Address', badgeVariant: 'warning' },
  DISPUTE: { label: 'Dispute', badgeVariant: 'danger' },
  OTHER: { label: 'Other', badgeVariant: 'neutral' },
};

export function ensurePrivateStorageDirs(): void {
  if (!fs.existsSync(PHOTOS_STORAGE_DIR)) fs.mkdirSync(PHOTOS_STORAGE_DIR, { recursive: true });
  if (!fs.existsSync(EXPORTS_STORAGE_DIR)) fs.mkdirSync(EXPORTS_STORAGE_DIR, { recursive: true });
}

export async function ensureFieldWorkTables(): Promise<void> {
  const connStr = process.env.DATABASE_URL?.trim();
  if (!connStr) return;
  const needsSsl =
    process.env.NODE_ENV === 'production' ||
    connStr.includes('render.com') ||
    connStr.includes('sslmode=require');
  const pool = new Pool({
    connectionString: connStr,
    max: 2,
    ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS field_visits (
        id UUID PRIMARY KEY,
        agency_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        account_number TEXT NOT NULL,
        campaign_id TEXT,
        visited_at TIMESTAMPTZ NOT NULL,
        submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        latitude DOUBLE PRECISION,
        longitude DOUBLE PRECISION,
        accuracy_m DOUBLE PRECISION,
        location_unavailable BOOLEAN NOT NULL DEFAULT FALSE,
        customer_status TEXT NOT NULL,
        customer_status_reason TEXT,
        feedback_notes TEXT NOT NULL,
        ptp_date DATE,
        ptp_amount NUMERIC(14,2),
        photo_url TEXT,
        photo_storage_key TEXT,
        customer_snapshot_json JSONB,
        idempotency_key TEXT,
        is_deleted BOOLEAN NOT NULL DEFAULT FALSE
      );
      CREATE INDEX IF NOT EXISTS idx_fv_agency_visited ON field_visits (agency_id, visited_at DESC);
      CREATE INDEX IF NOT EXISTS idx_fv_customer_visited ON field_visits (customer_id, visited_at DESC);
      CREATE INDEX IF NOT EXISTS idx_fv_employee_visited ON field_visits (employee_id, visited_at DESC);
      CREATE INDEX IF NOT EXISTS idx_fv_agency_status ON field_visits (agency_id, customer_status);

      CREATE TABLE IF NOT EXISTS field_visit_detail_updates (
        id UUID PRIMARY KEY,
        visit_id UUID NOT NULL REFERENCES field_visits(id) ON DELETE CASCADE,
        field_name TEXT NOT NULL,
        old_value TEXT NOT NULL DEFAULT '',
        new_value TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS field_visit_photos (
        id UUID PRIMARY KEY,
        visit_id UUID,
        agency_id TEXT NOT NULL,
        storage_key TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        uploaded_by TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS field_visit_exports (
        id UUID PRIMARY KEY,
        agency_id TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        format TEXT NOT NULL,
        filters_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        row_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        storage_key TEXT,
        file_name TEXT NOT NULL,
        error_message TEXT,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } catch (err) {
    console.error('[FieldWork] Table migration warning:', err instanceof Error ? err.message : err);
  } finally {
    await pool.end();
  }
}

export function maskPhoneLast4(phone?: string | null): string {
  const clean = (phone || '').trim();
  if (!clean) return '—';
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Strips EXIF / APP1 metadata markers from JPEG or eXIf/tEXt chunks from PNG
 * so uploaded field photos do not retain embedded EXIF GPS coordinates.
 */
export function stripExifFromImageBuffer(buf: Buffer, mimeType: string): Buffer {
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
    const chunks: Buffer[] = [buf.subarray(0, 2)];
    let offset = 2;
    while (offset + 3 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      if (marker === 0xda || marker === 0xd9) {
        chunks.push(buf.subarray(offset));
        break;
      }
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        chunks.push(buf.subarray(offset, offset + 2));
        offset += 2;
        continue;
      }
      const len = buf.readUInt16BE(offset + 2);
      if (offset + 2 + len > buf.length) {
        chunks.push(buf.subarray(offset));
        break;
      }
      // Strip APP1 (EXIF/XMP: 0xE1) and APP13 (IPTC: 0xED) and COM (0xFE)
      if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) {
        chunks.push(buf.subarray(offset, offset + 2 + len));
      }
      offset += 2 + len;
    }
    if (offset < buf.length) {
      chunks.push(buf.subarray(offset));
    }
    return Buffer.concat(chunks);
  }
  if (mimeType === 'image/png') {
    const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) return buf;
    const chunks: Buffer[] = [PNG_SIG];
    let offset = 8;
    while (offset + 12 <= buf.length) {
      const length = buf.readUInt32BE(offset);
      const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
      const end = offset + 12 + length;
      if (end > buf.length) break;
      if (type !== 'eXIf' && type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') {
        chunks.push(buf.subarray(offset, end));
      }
      offset = end;
      if (type === 'IEND') break;
    }
    return Buffer.concat(chunks);
  }
  return buf;
}

export function signFieldResourceToken(payload: {
  kind: 'photo' | 'export' | 'upload';
  resourceId: string;
  agencyId: string;
  expMs: number;
}): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyFieldResourceToken(
  token: string,
  expectedKind: 'photo' | 'export' | 'upload',
): { resourceId: string; agencyId: string; expMs: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      kind: string;
      resourceId: string;
      agencyId: string;
      expMs: number;
    };
    if (parsed.kind !== expectedKind) return null;
    if (Date.now() > parsed.expMs) return null;
    return { resourceId: parsed.resourceId, agencyId: parsed.agencyId, expMs: parsed.expMs };
  } catch {
    return null;
  }
}

export function buildSignedPhotoUrl(photoId: string, agencyId: string, ttlSeconds = 600): string {
  const token = signFieldResourceToken({
    kind: 'photo',
    resourceId: photoId,
    agencyId,
    expMs: Date.now() + ttlSeconds * 1000,
  });
  return `/api/field-visits/photos/file/${token}`;
}

export function buildSignedExportUrl(jobId: string, agencyId: string, ttlSeconds = 900): string {
  const token = signFieldResourceToken({
    kind: 'export',
    resourceId: jobId,
    agencyId,
    expMs: Date.now() + ttlSeconds * 1000,
  });
  return `/api/agency/exports/${encodeURIComponent(jobId)}/download?token=${encodeURIComponent(token)}`;
}

export interface FieldVisitQueryFilters {
  agencyId: string | null; // null = Super Admin (all agencies)
  from?: string;
  to?: string;
  employeeIds?: string[];
  campaignId?: string;
  customerStatuses?: CustomerFieldStatus[];
  hasPhoto?: boolean;
  search?: string;
  sort?: string;
}

function getIstDateOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export function filterFieldVisits(filters: FieldVisitQueryFilters): FieldVisit[] {
  const q = sanitizeString(filters.search || '').toLowerCase();
  const list = mockDb.fieldVisits.filter((v) => {
    if (v.isDeleted) return false;
    if (filters.agencyId && v.agencyId !== filters.agencyId) return false;
    const visitDay = getIstDateOnly(v.visitedAt);
    if (filters.from && visitDay < filters.from) return false;
    if (filters.to && visitDay > filters.to) return false;
    if (filters.employeeIds?.length && !filters.employeeIds.includes(v.employeeId)) return false;
    if (filters.campaignId && v.campaignId !== filters.campaignId && v.campaignName !== filters.campaignId) {
      return false;
    }
    if (filters.customerStatuses?.length && !filters.customerStatuses.includes(v.customerStatus)) {
      return false;
    }
    if (filters.hasPhoto === true && !v.photoId) return false;
    if (filters.hasPhoto === false && Boolean(v.photoId)) return false;
    if (q) {
      const hay = `${v.customerName} ${v.accountNumber} ${v.customerPhone} ${v.employeeName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const sort = filters.sort || 'visited_at:desc';
  const [field, dir] = sort.split(':');
  const mult = dir === 'asc' ? 1 : -1;
  list.sort((a, b) => {
    if (field === 'customer_name') return a.customerName.localeCompare(b.customerName) * mult;
    if (field === 'customer_status') return a.customerStatus.localeCompare(b.customerStatus) * mult;
    if (field === 'employee_name') return a.employeeName.localeCompare(b.employeeName) * mult;
    return a.visitedAt.localeCompare(b.visitedAt) * mult;
  });
  return list;
}

const summaryCache = new Map<string, { expiresAt: number; data: FieldWorkSummary }>();

export function invalidateFieldWorkSummaryCache(agencyId?: string | null): void {
  if (!agencyId) {
    summaryCache.clear();
    return;
  }
  summaryCache.delete(agencyId);
  summaryCache.delete('ALL');
}

export function getAgencyFieldWorkSummary(agencyId: string | null): FieldWorkSummary {
  const key = agencyId || 'ALL';
  const cached = summaryCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const visits = mockDb.fieldVisits.filter((v) => !v.isDeleted && (!agencyId || v.agencyId === agencyId));
  const nowIst = new Date(Date.now() + 330 * 60 * 1000);
  const todayIst = nowIst.toISOString().slice(0, 10);
  const weekAgoIst = new Date(nowIst.getTime() - 6 * 86400_000).toISOString().slice(0, 10);

  const countsByStatus = {} as Record<CustomerFieldStatus, number>;
  for (const s of CUSTOMER_FIELD_STATUS_VALUES) countsByStatus[s] = 0;

  let visitsToday = 0;
  let visitsThisWeek = 0;
  let withPhoto = 0;
  const empMap = new Map<string, { employeeId: string; employeeName: string; count: number }>();

  for (const v of visits) {
    countsByStatus[v.customerStatus] = (countsByStatus[v.customerStatus] || 0) + 1;
    const day = getIstDateOnly(v.visitedAt);
    if (day === todayIst) visitsToday += 1;
    if (day >= weekAgoIst && day <= todayIst) visitsThisWeek += 1;
    if (v.photoId) withPhoto += 1;
    const cur = empMap.get(v.employeeId) || {
      employeeId: v.employeeId,
      employeeName: v.employeeName,
      count: 0,
    };
    cur.count += 1;
    empMap.set(v.employeeId, cur);
  }

  const data: FieldWorkSummary = {
    totalVisits: visits.length,
    visitsToday,
    visitsThisWeek,
    photoCoveragePct: visits.length === 0 ? 0 : Math.round((withPhoto / visits.length) * 100),
    countsByStatus,
    visitsPerEmployee: Array.from(empMap.values()).sort((a, b) => b.count - a.count),
  };

  summaryCache.set(key, { expiresAt: Date.now() + 60_000, data });
  return data;
}

export function recordFieldAudit(opts: {
  userId: string;
  userName: string;
  role: string;
  agencyId?: string | null;
  action: string;
  entity: string;
  entityId: string;
  ip?: string | null;
  detailsJson?: Record<string, unknown>;
}): void {
  mockDb.auditLogs.unshift({
    id: `aud-fw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: opts.userId,
    userName: opts.userName,
    role: opts.role as typeof mockDb.users[number]['role'],
    action: opts.action,
    entity: opts.entity,
    entityId: opts.entityId,
    beforeJson: null,
    afterJson: null,
    ip: opts.ip || null,
    detailsJson: {
      agencyId: opts.agencyId || null,
      ...(opts.detailsJson || {}),
    },
    createdAt: new Date().toISOString(),
  });
  if (mockDb.auditLogs.length > 5000) {
    mockDb.auditLogs.length = 5000;
  }
}

export function cleanupExpiredFieldExports(): number {
  const nowIso = new Date().toISOString();
  let removed = 0;
  for (const job of mockDb.fieldVisitExportJobs) {
    if (job.expiresAt <= nowIso && job.storageKey) {
      const filePath = path.join(EXPORTS_STORAGE_DIR, job.storageKey);
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
          removed += 1;
        } catch {
          // ignore unlink error
        }
      }
      job.storageKey = null;
    }
  }
  return removed;
}
