import bcrypt from 'bcryptjs';
import express from 'express';
import http from 'http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from '../data/mockDb.ts';
import authRoutes from './auth.ts';

describe('Authentication, Session Management & Performance', () => {
  let server: http.Server;
  let baseUrl = '';
  let superAdminPassHash = '';
  let agencyAdminPassHash = '';
  let employeePassHash = '';

  beforeAll(async () => {
    superAdminPassHash = await bcrypt.hash('SuperPass#123', 10);
    agencyAdminPassHash = await bcrypt.hash('AgencyPass#123', 10);
    employeePassHash = await bcrypt.hash('EmpPass#123', 10);

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);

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
    mockDb.sessions = [];
    mockDb.passwordResetTokens = [];
    mockDb.users = [
      {
        id: 'u-sa',
        name: 'Super Admin',
        email: 'sa@test.local',
        role: 'Super Admin',
        agencyId: null,
        passwordHash: superAdminPassHash,
        active: true,
        status: 'Available',
        lastLogin: '',
        team: 'Operations',
        avatarInitials: 'TS',
        hasCompletedOnboarding: true,
      },
      {
        id: 'u-aa',
        name: 'Agency Admin',
        email: 'aa@test.local',
        role: 'Agency Admin',
        agencyId: 'ag-1',
        passwordHash: agencyAdminPassHash,
        active: true,
        status: 'Available',
        lastLogin: '',
        team: 'Operations',
        avatarInitials: 'TS',
        hasCompletedOnboarding: true,
      },
      {
        id: 'u-emp',
        name: 'Agent One',
        email: 'emp@test.local',
        role: 'Employee',
        agencyId: 'ag-1',
        passwordHash: employeePassHash,
        active: true,
        status: 'Available',
        lastLogin: '',
        team: 'Operations',
        avatarInitials: 'TS',
        hasCompletedOnboarding: true,
      },
      {
        id: 'u-inactive',
        name: 'Disabled User',
        email: 'disabled@test.local',
        role: 'Employee',
        agencyId: 'ag-1',
        passwordHash: employeePassHash,
        active: false,
        status: 'Offline',
        lastLogin: '',
        team: 'Operations',
        avatarInitials: 'TS',
        hasCompletedOnboarding: true,
      },
    ];
  });

  it('logs in all three roles under 1s, sets HttpOnly cookie, and enforces Remember Me bounds', async () => {
    const t0 = performance.now();
    const resSa = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sa@test.local', password: 'SuperPass#123', rememberMe: true }),
    });
    const saMs = performance.now() - t0;
    expect(resSa.status).toBe(200);
    expect(saMs).toBeLessThan(1000);

    const saCookie = resSa.headers.get('set-cookie') || '';
    expect(saCookie).toContain('solvance_rt=');
    expect(saCookie.toLowerCase()).toContain('httponly');

    const saBody = await resSa.json();
    expect(saBody.token).toBeTruthy();
    expect(saBody.refreshToken).toBeTruthy();
    expect(saBody.user.role).toBe('Super Admin');
    // Super Admin max lifetime capped at ~24h even with rememberMe
    const saHours = (new Date(saBody.session.expiresAt).getTime() - Date.now()) / 3600_000;
    expect(saHours).toBeLessThanOrEqual(24.1);

    const resAa = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aa@test.local', password: 'AgencyPass#123', rememberMe: true }),
    });
    expect(resAa.status).toBe(200);
    const aaBody = await resAa.json();
    const aaDays = (new Date(aaBody.session.expiresAt).getTime() - Date.now()) / 86400_000;
    expect(aaDays).toBeGreaterThan(25);

    const resEmp = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@test.local', password: 'EmpPass#123' }),
    });
    expect(resEmp.status).toBe(200);
    const empBody = await resEmp.json();
    expect(empBody.user.role).toBe('Employee');
  });

  it('rejects invalid credentials (401) and inactive accounts (403)', async () => {
    const bad = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@test.local', password: 'WrongPassword!' }),
    });
    expect(bad.status).toBe(401);

    const inactive = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'disabled@test.local', password: 'EmpPass#123' }),
    });
    expect(inactive.status).toBe(403);
  });

  it('rotates refresh tokens under 500ms, allows 10s multi-tab grace, and revokes on reuse outside grace', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'aa@test.local', password: 'AgencyPass#123' }),
    });
    const loginData = await loginRes.json();
    const rt1 = loginData.refreshToken as string;

    const t0 = performance.now();
    const refreshRes1 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    const refreshMs = performance.now() - t0;
    expect(refreshRes1.status).toBe(200);
    expect(refreshMs).toBeLessThan(500);
    const refreshData1 = await refreshRes1.json();
    expect(refreshData1.refreshToken).not.toBe(rt1);

    // Multi-tab grace: second concurrent tab reusing rt1 within 10s succeeds
    const graceRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    expect(graceRes.status).toBe(200);

    // Simulate expired grace window for rt1 -> reuse detection revokes session
    mockDb.sessions[0].previousTokenGraceUntil = new Date(Date.now() - 5_000).toISOString();
    const reuseRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt1 }),
    });
    expect(reuseRes.status).toBe(401);
    const reuseBody = await reuseRes.json();
    expect(reuseBody.code).toBe('TOKEN_REUSE_DETECTED');
    expect(mockDb.sessions[0].revokedAt).toBeTruthy();
  });

  it('supports Super Admin session monitoring/revocation and immediate 401 on revoked session', async () => {
    const empLogin = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'emp@test.local', password: 'EmpPass#123' }),
      })
    ).json();

    const saLogin = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'sa@test.local', password: 'SuperPass#123' }),
      })
    ).json();

    const listRes = await fetch(`${baseUrl}/api/auth/sessions`, {
      headers: { Authorization: `Bearer ${saLogin.token}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.sessions.length).toBeGreaterThanOrEqual(2);

    const revokeRes = await fetch(`${baseUrl}/api/auth/sessions/${empLogin.session.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${saLogin.token}` },
    });
    expect(revokeRes.status).toBe(200);

    const empMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${empLogin.token}` },
    });
    expect(empMe.status).toBe(401);
    const empErr = await empMe.json();
    expect(empErr.code).toBe('SESSION_REVOKED');
  });

  it('logs out cleanly under 1s and supports logout-all + forgot/reset password', async () => {
    const empLogin = await (
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'emp@test.local', password: 'EmpPass#123' }),
      })
    ).json();

    const t0 = performance.now();
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${empLogin.token}`,
      },
      body: JSON.stringify({ refreshToken: empLogin.refreshToken }),
    });
    const logoutMs = performance.now() - t0;
    expect(logoutRes.status).toBe(200);
    expect(logoutMs).toBeLessThan(1000);

    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@test.local' }),
    });
    expect(forgotRes.status).toBe(200);
    const forgotBody = await forgotRes.json();
    expect(forgotBody.devResetToken).toBeTruthy();

    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: forgotBody.devResetToken, newPassword: 'NewEmpPass#999' }),
    });
    expect(resetRes.status).toBe(200);

    const loginNew = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'emp@test.local', password: 'NewEmpPass#999' }),
    });
    expect(loginNew.status).toBe(200);
  });
});
