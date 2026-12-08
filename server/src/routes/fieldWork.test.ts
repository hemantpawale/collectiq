import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import { JWT_SECRET } from '../middleware/auth.ts';
import {
  escapeCsvCell,
  FIELD_VISIT_EXPORT_HEADERS,
  neutralizeFormulaInjection,
  resetExportRateLimitForTests,
} from '../services/fieldWorkExport.ts';
import { stripExifFromImageBuffer } from '../services/fieldWorkStore.ts';
import { createFieldWorkRouter } from './fieldWork.ts';

function signToken(payload: {
  sub: string;
  email: string;
  role: string;
  name: string;
  agencyId: string | null;
}) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Field Work Visit Feedback, Private Photos, RBAC & Streaming CSV/XLSX Exports', () => {
  let server: http.Server;
  let baseUrl = '';
  const nowIso = new Date().toISOString();

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createFieldWorkRouter());
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetExportRateLimitForTests();
    mockDb.agencies = [
      {
        id: 'ag-a',
        agencyName: 'Alpha Recovery',
        contactEmail: 'alpha@demo.com',
        contactPhone: '+919000000001',
        maxSeats: 10,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'ag-b',
        agencyName: 'Beta Recovery',
        contactEmail: 'beta@demo.com',
        contactPhone: '+919000000002',
        maxSeats: 10,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    mockDb.users = [
      {
        id: 'u-aga',
        agencyId: 'ag-a',
        name: 'Alpha Agency Admin',
        email: 'aga@demo.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'AA',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-agb',
        agencyId: 'ag-b',
        name: 'Beta Agency Admin',
        email: 'agb@demo.com',
        passwordHash: 'x',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Ops',
        avatarInitials: 'BA',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-empa',
        agencyId: 'ag-a',
        name: 'FOS Alpha 1',
        email: 'fosa@demo.com',
        passwordHash: 'x',
        role: 'FOS',
        status: 'Available',
        team: 'Field',
        avatarInitials: 'F1',
        active: true,
        lastLogin: '',
      },
      {
        id: 'u-empb',
        agencyId: 'ag-a',
        name: 'FOS Alpha 2',
        email: 'fosa2@demo.com',
        passwordHash: 'x',
        role: 'FOS',
        status: 'Available',
        team: 'Field',
        avatarInitials: 'F2',
        active: true,
        lastLogin: '',
      },
    ];
    mockDb.accounts = [
      {
        id: 'acc-fw-1',
        agencyId: 'ag-a',
        portfolioId: 'pf-1',
        accountNumber: 'LN-FW-101',
        customerName: 'Rohan Kulkarni',
        crNumber: 'CR-1',
        phone: '+919876543210',
        altPhone: '',
        email: '',
        address: '10 MG Road',
        city: 'Pune',
        state: 'MH',
        source: 'Field',
        campaign: 'HDFC PL',
        group: 'Std',
        bucket: '61-90',
        tcl: 'Std',
        fosId: 'u-empa',
        fosName: 'FOS Alpha 1',
        agentId: 'u-empa',
        agentName: 'FOS Alpha 1',
        principalAmount: 150000,
        overdueAmount: 25000,
        ptpAmount: 0,
        dpd: 65,
        disposition: 'NC',
        dpCode: 'NC',
        vintage: '0-3M',
        allocationDate: nowIso.slice(0, 10),
        lastContactedAt: '',
        nextFollowUpAt: '',
        lat: 18.5204,
        lng: 73.8567,
        status: 'Active',
      },
    ];
    mockDb.portfolios = [];
    mockDb.fieldVisits = [];
    mockDb.fieldVisitDetailUpdates = [];
    mockDb.fieldVisitPhotos = [];
    mockDb.fieldVisitExportJobs = [];
    mockDb.auditLogs = [];
  });

  const tokAgA = () => signToken({ sub: 'u-aga', email: 'aga@demo.com', role: 'Agency Admin', name: 'Alpha Agency Admin', agencyId: 'ag-a' });
  const tokAgB = () => signToken({ sub: 'u-agb', email: 'agb@demo.com', role: 'Agency Admin', name: 'Beta Agency Admin', agencyId: 'ag-b' });
  const tokEmpA = () => signToken({ sub: 'u-empa', email: 'fosa@demo.com', role: 'FOS', name: 'FOS Alpha 1', agencyId: 'ag-a' });
  const tokEmpA2 = () => signToken({ sub: 'u-empb', email: 'fosa2@demo.com', role: 'FOS', name: 'FOS Alpha 2', agencyId: 'ag-a' });

  it('neutralizes CSV/XLSX formula injection cells (=, +, -, @, tab, CR) and strips JPEG EXIF', () => {
    expect(neutralizeFormulaInjection('=CMD()')).toBe("'=CMD()");
    expect(neutralizeFormulaInjection('+1+1')).toBe("'+1+1");
    expect(neutralizeFormulaInjection('-100')).toBe("'-100");
    expect(neutralizeFormulaInjection('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(escapeCsvCell('=1+1, "test"')).toBe('"\'=1+1, ""test"""');

    // Minimal JPEG SOI + APP1 (EXIF) + EOI
    const fakeJpegWithExif = Buffer.from([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66,
      0xff, 0xd9,
    ]);
    const stripped = stripExifFromImageBuffer(fakeJpegWithExif, 'image/jpeg');
    expect(stripped.equals(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(true);
  });

  it('validates photo upload limits/types and supports employee submit -> 24h edit -> customer update', async () => {
    // Invalid MIME rejected
    const badMime = await fetch(`${baseUrl}/api/field-visits/photos/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ mimeType: 'image/gif', sizeBytes: 1000 }),
    });
    expect(badMime.status).toBe(400);

    // Oversized rejected (> 5MB)
    const bigPhoto = await fetch(`${baseUrl}/api/field-visits/photos/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ mimeType: 'image/png', sizeBytes: 6 * 1024 * 1024 }),
    });
    expect(bigPhoto.status).toBe(400);

    // Valid PNG upload
    const slotRes = await fetch(`${baseUrl}/api/field-visits/photos/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ mimeType: 'image/png', sizeBytes: 68 }),
    });
    expect(slotRes.status).toBe(201);
    const slot = (await slotRes.json()) as { uploadId: string; uploadUrl: string };

    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const putRes = await fetch(`${baseUrl}${slot.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png', Authorization: `Bearer ${tokEmpA()}` },
      body: pngBytes,
    });
    expect(putRes.status).toBe(200);

    const futureDate = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    const submitRes = await fetch(`${baseUrl}/api/field-visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({
        customer_id: 'acc-fw-1',
        latitude: 18.525,
        longitude: 73.858,
        customer_status: 'PROMISE_TO_PAY',
        feedback_notes: '=Confirmed borrower at residence; promised to pay via UPI',
        ptp_date: futureDate,
        ptp_amount: 12000,
        photo_upload_id: slot.uploadId,
        customer_detail_updates: [{ field_name: 'address', new_value: '22 FC Road' }],
        idempotency_key: 'idem-1',
      }),
    });
    expect(submitRes.status).toBe(201);
    const created = (await submitRes.json()) as { visit: { id: string; hasPhoto: boolean } };
    expect(created.visit.hasPhoto).toBe(true);

    // Idempotent duplicate returns 200 without creating second visit
    const dupRes = await fetch(`${baseUrl}/api/field-visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({
        customer_id: 'acc-fw-1',
        customer_status: 'PROMISE_TO_PAY',
        feedback_notes: 'Duplicate offline retry',
        ptp_date: futureDate,
        idempotency_key: 'idem-1',
      }),
    });
    expect(dupRes.status).toBe(200);
    expect(mockDb.fieldVisits).toHaveLength(1);

    // Customer denormalized status & updated address
    expect(mockDb.accounts[0].lastFieldStatus).toBe('PROMISE_TO_PAY');
    expect(mockDb.accounts[0].address).toBe('22 FC Road');

    // Different employee cannot edit
    const otherEdit = await fetch(`${baseUrl}/api/field-visits/${created.visit.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA2()}` },
      body: JSON.stringify({ feedback_notes: 'Unauthorized edit attempt by another FOS' }),
    });
    expect(otherEdit.status).toBe(403);

    // Owning employee can edit within 24h
    const ownEdit = await fetch(`${baseUrl}/api/field-visits/${created.visit.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({ feedback_notes: '=Updated notes after follow-up call' }),
    });
    expect(ownEdit.status).toBe(200);
  });

  it('blocks employees with 403 on all /api/agency/* endpoints and returns 404 on cross-agency access', async () => {
    const createRes = await fetch(`${baseUrl}/api/field-visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({
        customer_id: 'acc-fw-1',
        customer_status: 'CONTACTED',
        feedback_notes: 'Met borrower at home; verified KYC documents.',
      }),
    });
    const visitId = ((await createRes.json()) as { visit: { id: string } }).visit.id;

    // Employee blocked (403)
    expect((await fetch(`${baseUrl}/api/agency/field-visits`, { headers: { Authorization: `Bearer ${tokEmpA()}` } })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/agency/field-visits/export?format=csv`, { headers: { Authorization: `Bearer ${tokEmpA()}` } })).status).toBe(403);
    expect((await fetch(`${baseUrl}/api/agency/field-work/summary`, { headers: { Authorization: `Bearer ${tokEmpA()}` } })).status).toBe(403);

    // Cross-agency returns 404 (not 403)
    const crossDetail = await fetch(`${baseUrl}/api/agency/field-visits/${visitId}`, {
      headers: { Authorization: `Bearer ${tokAgB()}` },
    });
    expect(crossDetail.status).toBe(404);
  });

  it('streams UTF-8 BOM CSV and frozen/auto-filtered XLSX matching list count, plus async job & 429 rate limit', async () => {
    const futureDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    await fetch(`${baseUrl}/api/field-visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokEmpA()}` },
      body: JSON.stringify({
        customer_id: 'acc-fw-1',
        customer_status: 'PROMISE_TO_PAY',
        feedback_notes: '=Formula test notes हिंदी Unicode check',
        ptp_date: futureDate,
        ptp_amount: 5500,
      }),
    });

    const listRes = await fetch(`${baseUrl}/api/agency/field-visits`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    const listJson = (await listRes.json()) as { total: number; items: unknown[] };
    expect(listJson.total).toBe(1);

    // CSV export
    const csvRes = await fetch(`${baseUrl}/api/agency/field-visits/export?format=csv`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-disposition')).toContain('attachment; filename="field-visits_alpha-recovery');
    const csvBuf = Buffer.from(await csvRes.arrayBuffer());
    // UTF-8 BOM EF BB BF
    expect(csvBuf[0]).toBe(0xef);
    expect(csvBuf[1]).toBe(0xbb);
    expect(csvBuf[2]).toBe(0xbf);
    const csvText = csvBuf.toString('utf8').slice(1);
    const lines = csvText.trim().split(/\r?\n/);
    expect(lines.length).toBe(listJson.total + 1); // header + matching rows
    expect(lines[0]).toBe(FIELD_VISIT_EXPORT_HEADERS.join(','));
    expect(csvText).toContain("'=Formula test notes हिंदी Unicode check");
    expect(csvText).toContain('********3210'); // masked phone by default

    // XLSX export
    const xlsxRes = await fetch(`${baseUrl}/api/agency/field-visits/export?format=xlsx`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(xlsxRes.status).toBe(200);
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const sheet = wb.getWorksheet('Field Visits');
    expect(sheet).toBeTruthy();
    expect(sheet?.views[0]?.state).toBe('frozen');
    expect((sheet?.views[0] as { ySplit?: number } | undefined)?.ySplit).toBe(1);
    expect(sheet?.autoFilter).toBe('A1:S1');
    expect(sheet?.rowCount).toBe(2);
    expect(sheet?.getRow(2).getCell(2).value instanceof Date).toBe(true);
    expect(wb.getWorksheet('Summary')).toBeTruthy();

    // Async threshold (> _test_sync_limit=0) -> 202
    const asyncRes = await fetch(`${baseUrl}/api/agency/field-visits/export?format=csv&_test_sync_limit=0`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(asyncRes.status).toBe(202);
    const asyncJson = (await asyncRes.json()) as { jobId: string };
    await new Promise((r) => setTimeout(r, 150));
    const pollRes = await fetch(`${baseUrl}/api/agency/exports/${asyncJson.jobId}`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    const pollJson = (await pollRes.json()) as { job: { status: string; downloadUrl: string } };
    expect(pollJson.job.status).toBe('ready');

    // Cross-agency cannot access job
    expect((await fetch(`${baseUrl}/api/agency/exports/${asyncJson.jobId}`, { headers: { Authorization: `Bearer ${tokAgB()}` } })).status).toBe(404);

    // Rate limit: 3 exports used so far; consume 7 more -> 11th returns 429
    for (let i = 0; i < 7; i += 1) {
      await fetch(`${baseUrl}/api/agency/field-visits/export?format=csv`, {
        headers: { Authorization: `Bearer ${tokAgA()}` },
      });
    }
    const rateRes = await fetch(`${baseUrl}/api/agency/field-visits/export?format=csv`, {
      headers: { Authorization: `Bearer ${tokAgA()}` },
    });
    expect(rateRes.status).toBe(429);
  });
});
