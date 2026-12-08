import fs from 'fs';
import express from 'express';
import http from 'http';
import bcrypt from 'bcryptjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from './mockDb.ts';
import { DB_FILE_PATH, initPersistence, saveDatabase } from './persistence.ts';
import authRoutes from '../routes/auth.ts';
import operationsRoutes from '../routes/operations.ts';

describe('P0 Persistence Integrity: Auth Independence, Zero-Agency Guard & Soft Delete', () => {
  let server: http.Server;
  let baseUrl = '';
  let originalDbRaw: string | null = null;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    app.use('/api', operationsRoutes);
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
    originalDbRaw = fs.existsSync(DB_FILE_PATH) ? fs.readFileSync(DB_FILE_PATH, 'utf8') : null;
    const now = new Date().toISOString();
    mockDb.agencies = [];
    mockDb.agencySubscriptions = [];
    mockDb.sessions = [];
    mockDb.auditLogs = [];
    mockDb.users = [
      {
        id: 'usr-sa-test',
        agencyId: null,
        name: 'Super Admin',
        email: 'sa-persist@demo.com',
        passwordHash: bcrypt.hashSync('Demo@12345', 8),
        role: 'Super Admin',
        status: 'Available',
        team: 'HQ',
        avatarInitials: 'SA',
        active: true,
        lastLogin: now,
        hasCompletedOnboarding: true,
      },
    ];
  });

  afterEach(() => {
    if (originalDbRaw !== null) {
      fs.writeFileSync(DB_FILE_PATH, originalDbRaw, 'utf8');
    }
  });

  it('preserves onboarded agencies across logout, re-login, and simulated server restart', async () => {
    // 1. Login as Super Admin
    const login1 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sa-persist@demo.com', password: 'Demo@12345' }),
    });
    expect(login1.status).toBe(200);
    const { token: tok1, refreshToken: rt1 } = (await login1.json()) as {
      token: string;
      refreshToken: string;
    };

    // 2. Onboard an agency
    const createRes = await fetch(`${baseUrl}/api/superadmin/agencies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok1}` },
      body: JSON.stringify({
        agencyName: 'Apex Recovery Solutions',
        contactEmail: 'ops@apex.demo.com',
        contactPhone: '+919800000099',
        adminName: 'Apex Admin',
        adminEmail: 'apex.admin@demo.com',
        adminPassword: 'Password@123',
        planId: 'plan-starter',
        billingCycle: 'monthly',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { agency: { id: string } };
    saveDatabase();

    // 3. Logout
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok1}` },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    expect(logoutRes.status).toBe(200);

    // 4. Login again & verify agency persists
    const login2 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sa-persist@demo.com', password: 'Demo@12345' }),
    });
    expect(login2.status).toBe(200);
    const { token: tok2 } = (await login2.json()) as { token: string };

    const listRes = await fetch(`${baseUrl}/api/admin/agencies`, {
      headers: { Authorization: `Bearer ${tok2}` },
    });
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { agencies: Array<{ id: string; agencyName: string }> };
    expect(listData.agencies.some((a) => a.id === created.agency.id && a.agencyName === 'Apex Recovery Solutions')).toBe(
      true,
    );

    // 5. Simulate server restart (wipe in-memory arrays and reload from disk)
    mockDb.agencies = [];
    mockDb.users = [];
    initPersistence();
    expect(mockDb.agencies.some((a) => a.id === created.agency.id)).toBe(true);
  });

  it('refuses to overwrite non-empty persisted agencies with 0 agencies (critical guard)', () => {
    const now = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-guard-1',
        agencyName: 'Guarded Agency',
        contactEmail: 'guard@demo.com',
        contactPhone: '+919800000010',
        maxSeats: 10,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ];
    saveDatabase();

    // Attempt accidental blank overwrite
    mockDb.agencies = [];
    saveDatabase();

    initPersistence();
    expect(mockDb.agencies).toHaveLength(1);
    expect(mockDb.agencies[0].id).toBe('ag-guard-1');
  });

  it('blocks unauthorized agency deletion and preserves soft-deleted records with audit metadata', async () => {
    const now = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-del-1',
        agencyName: 'Soft Delete Agency',
        contactEmail: 'del@demo.com',
        contactPhone: '+919800000011',
        maxSeats: 5,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ];
    mockDb.users.push({
      id: 'usr-emp-del',
      agencyId: 'ag-del-1',
      name: 'Emp User',
      email: 'emp-del@demo.com',
      passwordHash: bcrypt.hashSync('Demo@12345', 8),
      role: 'Employee',
      status: 'Available',
      team: 'Ops',
      avatarInitials: 'EU',
      active: true,
      lastLogin: now,
    });

    const empLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp-del@demo.com', password: 'Demo@12345' }),
    });
    const { token: empTok } = (await empLogin.json()) as { token: string };

    // Employee cannot delete agency
    const unauthDel = await fetch(`${baseUrl}/api/admin/agencies/ag-del-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${empTok}` },
    });
    expect(unauthDel.status).toBe(403);
    expect(mockDb.agencies[0].deletedAt).toBeUndefined();

    // Super Admin can soft-delete
    const saLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sa-persist@demo.com', password: 'Demo@12345' }),
    });
    const { token: saTok } = (await saLogin.json()) as { token: string };

    const authDel = await fetch(`${baseUrl}/api/admin/agencies/ag-del-1`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saTok}` },
      body: JSON.stringify({ reason: 'Contract ended' }),
    });
    expect(authDel.status).toBe(200);
    expect(mockDb.agencies[0].deletedAt).toBeTruthy();
  });
});
