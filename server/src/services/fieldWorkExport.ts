import fs from 'fs';
import path from 'path';
import { Writable } from 'stream';
import ExcelJS from 'exceljs';
import { FieldVisit } from '../types.ts';
import {
  buildSignedPhotoUrl,
  CUSTOMER_FIELD_STATUS_VALUES,
  ensurePrivateStorageDirs,
  EXPORTS_STORAGE_DIR,
  maskPhoneLast4,
} from './fieldWorkStore.ts';

export const FIELD_VISIT_EXPORT_HEADERS = [
  'Visit ID',
  'Visited At',
  'Employee ID',
  'Employee Name',
  'Customer ID',
  'Customer Name',
  'Account No.',
  'Campaign',
  'Customer Status',
  'PTP Date',
  'PTP Amount',
  'Feedback Notes',
  'Has Photo',
  'Photo URL',
  'Latitude',
  'Longitude',
  'Location Accuracy (m)',
  'Changed Fields',
  'Submitted At',
] as const;

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;

export function neutralizeFormulaInjection(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (FORMULA_INJECTION_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function escapeCsvCell(value: unknown): string {
  const safe = neutralizeFormulaInjection(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function toIstIsoString(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return `${ist.toISOString().slice(0, 19)}+05:30`;
}

export interface ExportRowContext {
  includePhotoUrls: boolean;
  includeUnmaskedPhone?: boolean;
  baseUrl?: string;
}

export function buildFieldVisitExportRow(visit: FieldVisit, ctx: ExportRowContext): unknown[] {
  const photoRel =
    ctx.includePhotoUrls && visit.photoId
      ? buildSignedPhotoUrl(visit.photoId, visit.agencyId, 24 * 3600)
      : '';
  const photoUrl = photoRel && ctx.baseUrl ? `${ctx.baseUrl}${photoRel}` : photoRel;

  const customerNameWithOptionalPhone = ctx.includeUnmaskedPhone
    ? `${visit.customerName} (${visit.customerPhone})`
    : `${visit.customerName} (${maskPhoneLast4(visit.customerPhone)})`;

  return [
    visit.id,
    toIstIsoString(visit.visitedAt),
    visit.employeeId,
    visit.employeeName,
    visit.customerId,
    customerNameWithOptionalPhone,
    visit.accountNumber,
    visit.campaignName || '',
    visit.customerStatus,
    visit.ptpDate || '',
    visit.ptpAmount !== null && visit.ptpAmount !== undefined ? visit.ptpAmount : '',
    visit.feedbackNotes,
    visit.photoId ? 'Yes' : 'No',
    photoUrl,
    visit.latitude !== null && visit.latitude !== undefined ? visit.latitude : '',
    visit.longitude !== null && visit.longitude !== undefined ? visit.longitude : '',
    visit.accuracyM !== null && visit.accuracyM !== undefined ? visit.accuracyM : '',
    visit.changedFields.join(', '),
    toIstIsoString(visit.submittedAt),
  ];
}

export async function streamFieldVisitsCsv(
  visits: FieldVisit[],
  output: Writable,
  ctx: ExportRowContext,
): Promise<void> {
  // UTF-8 BOM for Excel Indic/Unicode compatibility
  output.write('\uFEFF');
  output.write(`${FIELD_VISIT_EXPORT_HEADERS.map(escapeCsvCell).join(',')}\r\n`);
  for (const visit of visits) {
    const row = buildFieldVisitExportRow(visit, ctx);
    const line = `${row.map(escapeCsvCell).join(',')}\r\n`;
    if (!output.write(line)) {
      await new Promise<void>((resolve) => output.once('drain', resolve));
    }
  }
}

export async function streamFieldVisitsXlsx(
  visits: FieldVisit[],
  output: Writable,
  ctx: ExportRowContext,
): Promise<void> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: output,
    useStyles: true,
    useSharedStrings: true,
  });

  const sheet = workbook.addWorksheet('Field Visits', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Visit ID', key: 'id', width: 38 },
    { header: 'Visited At', key: 'visitedAt', width: 22, style: { numFmt: 'yyyy-mm-dd hh:mm:ss' } },
    { header: 'Employee ID', key: 'employeeId', width: 18 },
    { header: 'Employee Name', key: 'employeeName', width: 22 },
    { header: 'Customer ID', key: 'customerId', width: 20 },
    { header: 'Customer Name', key: 'customerName', width: 28 },
    { header: 'Account No.', key: 'accountNumber', width: 18 },
    { header: 'Campaign', key: 'campaignName', width: 22 },
    { header: 'Customer Status', key: 'customerStatus', width: 22 },
    { header: 'PTP Date', key: 'ptpDate', width: 14, style: { numFmt: 'yyyy-mm-dd' } },
    { header: 'PTP Amount', key: 'ptpAmount', width: 14, style: { numFmt: '#,##0.00' } },
    { header: 'Feedback Notes', key: 'feedbackNotes', width: 42 },
    { header: 'Has Photo', key: 'hasPhoto', width: 12 },
    { header: 'Photo URL', key: 'photoUrl', width: 44 },
    { header: 'Latitude', key: 'latitude', width: 14 },
    { header: 'Longitude', key: 'longitude', width: 14 },
    { header: 'Location Accuracy (m)', key: 'accuracyM', width: 20 },
    { header: 'Changed Fields', key: 'changedFields', width: 26 },
    { header: 'Submitted At', key: 'submittedAt', width: 22, style: { numFmt: 'yyyy-mm-dd hh:mm:ss' } },
  ];

  sheet.autoFilter = 'A1:S1';
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.commit();

  const statusCounts = new Map<string, number>();
  for (const s of CUSTOMER_FIELD_STATUS_VALUES) statusCounts.set(s, 0);
  const empCounts = new Map<string, { name: string; count: number }>();

  for (const visit of visits) {
    statusCounts.set(visit.customerStatus, (statusCounts.get(visit.customerStatus) || 0) + 1);
    const curEmp = empCounts.get(visit.employeeId) || { name: visit.employeeName, count: 0 };
    curEmp.count += 1;
    empCounts.set(visit.employeeId, curEmp);

    const row = buildFieldVisitExportRow(visit, ctx);
    const visitedDateObj = new Date(visit.visitedAt);
    const submittedDateObj = new Date(visit.submittedAt);
    const ptpDateObj = visit.ptpDate ? new Date(`${visit.ptpDate}T00:00:00Z`) : null;

    const r = sheet.addRow([
      neutralizeFormulaInjection(row[0]),
      Number.isNaN(visitedDateObj.getTime()) ? String(row[1]) : visitedDateObj,
      neutralizeFormulaInjection(row[2]),
      neutralizeFormulaInjection(row[3]),
      neutralizeFormulaInjection(row[4]),
      neutralizeFormulaInjection(row[5]),
      neutralizeFormulaInjection(row[6]),
      neutralizeFormulaInjection(row[7]),
      neutralizeFormulaInjection(row[8]),
      ptpDateObj && !Number.isNaN(ptpDateObj.getTime()) ? ptpDateObj : '',
      typeof visit.ptpAmount === 'number' ? visit.ptpAmount : '',
      neutralizeFormulaInjection(row[11]),
      row[12],
      neutralizeFormulaInjection(row[13]),
      typeof visit.latitude === 'number' ? visit.latitude : '',
      typeof visit.longitude === 'number' ? visit.longitude : '',
      typeof visit.accuracyM === 'number' ? visit.accuracyM : '',
      neutralizeFormulaInjection(row[17]),
      Number.isNaN(submittedDateObj.getTime()) ? String(row[18]) : submittedDateObj,
    ]);
    r.commit();
  }
  await sheet.commit();

  const summary = workbook.addWorksheet('Summary');
  summary.columns = [
    { header: 'Category', key: 'cat', width: 26 },
    { header: 'Key', key: 'key', width: 28 },
    { header: 'Count', key: 'count', width: 14 },
  ];
  summary.getRow(1).font = { bold: true };
  summary.getRow(1).commit();
  for (const [status, count] of statusCounts.entries()) {
    summary.addRow(['Customer Status', status, count]).commit();
  }
  for (const [empId, info] of empCounts.entries()) {
    summary.addRow(['Employee', `${info.name} (${empId})`, info.count]).commit();
  }
  await summary.commit();
  await workbook.commit();
}

export async function writeExportFileToPrivateStorage(
  visits: FieldVisit[],
  format: 'csv' | 'xlsx',
  storageKey: string,
  ctx: ExportRowContext,
): Promise<void> {
  ensurePrivateStorageDirs();
  const dest = path.join(EXPORTS_STORAGE_DIR, storageKey);
  const ws = fs.createWriteStream(dest);
  if (format === 'csv') {
    await streamFieldVisitsCsv(visits, ws, ctx);
    await new Promise<void>((resolve, reject) => {
      ws.on('finish', resolve);
      ws.on('error', reject);
      ws.end();
    });
  } else {
    await streamFieldVisitsXlsx(visits, ws, ctx);
  }
}

// Rate limit: max 10 exports per agency user per hour
const exportRateBuckets = new Map<string, number[]>();

export function checkAndConsumeExportRateLimit(userId: string, maxPerHour = 10): {
  allowed: boolean;
  retryAfterMinutes: number;
} {
  const now = Date.now();
  const oneHourAgo = now - 3600_000;
  const recent = (exportRateBuckets.get(userId) || []).filter((ts) => ts > oneHourAgo);
  if (recent.length >= maxPerHour) {
    const oldest = recent[0];
    const retryAfterMinutes = Math.max(1, Math.ceil((oldest + 3600_000 - now) / 60_000));
    exportRateBuckets.set(userId, recent);
    return { allowed: false, retryAfterMinutes };
  }
  recent.push(now);
  exportRateBuckets.set(userId, recent);
  return { allowed: true, retryAfterMinutes: 0 };
}

export function resetExportRateLimitForTests(): void {
  exportRateBuckets.clear();
}
