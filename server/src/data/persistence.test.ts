import fs from 'fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockDb } from './mockDb.ts';
import {
  applySnapshotToMemory,
  DB_FILE_PATH,
  initPersistence,
  saveDatabase,
  snapshotDatabase,
} from './persistence.ts';

describe('Permanent Data Persistence & Zero Automatic Deletion', () => {
  let originalDbRaw: string | null = null;

  beforeEach(() => {
    originalDbRaw = fs.existsSync(DB_FILE_PATH) ? fs.readFileSync(DB_FILE_PATH, 'utf8') : null;
  });

  it('persists agencies and employees across simulated server restart', () => {
    const now = new Date().toISOString();
    mockDb.agencies = [
      {
        id: 'ag-persist-1',
        agencyName: 'Persistent Recovery Pvt Ltd',
        contactEmail: 'ops@persist.in',
        contactPhone: '+919900112233',
        maxSeats: 20,
        status: 'active',
        subscriptionStatus: 'active',
        createdAt: now,
        updatedAt: now,
      },
    ];
    mockDb.users = [
      {
        id: 'usr-persist-1',
        agencyId: 'ag-persist-1',
        name: 'Persistent Admin',
        email: 'admin@persist.in',
        passwordHash: '$2a$10$dummy',
        role: 'Agency Admin',
        status: 'Available',
        team: 'Management',
        avatarInitials: 'PA',
        active: true,
        lastLogin: now,
      },
    ];

    saveDatabase();

    // Simulate process restart clearing memory
    mockDb.agencies = [];
    mockDb.users = [];

    initPersistence();
    expect(mockDb.agencies).toHaveLength(1);
    expect(mockDb.agencies[0].id).toBe('ag-persist-1');
    expect(mockDb.users.some((u) => u.id === 'usr-persist-1')).toBe(true);

    if (originalDbRaw !== null) {
      fs.writeFileSync(DB_FILE_PATH, originalDbRaw, 'utf8');
    }
  });

  it('never wipes existing agencies or accounts when legacy purge flags are absent', () => {
    const snap = snapshotDatabase();
    snap.purgedV2 = false;
    snap.purgedPortfolioV3 = false;
    snap.preserved.agencies = [
      {
        id: 'ag-keep-1',
        agencyName: 'Never Wipe Agency',
        contactEmail: 'keep@agency.in',
        contactPhone: '+919900112244',
        maxSeats: 10,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    applySnapshotToMemory(snap);
    expect(mockDb.agencies.some((a) => a.id === 'ag-keep-1')).toBe(true);

    if (originalDbRaw !== null) {
      fs.writeFileSync(DB_FILE_PATH, originalDbRaw, 'utf8');
    }
  });
});
