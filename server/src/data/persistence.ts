import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createDefaultPortfolios, mockDb } from './mockDb.ts';
import { telephonyStore } from '../telephony/store.ts';
import {
  generateDefaultAgencies,
  generateDefaultAgencySubscriptions,
  generateDefaultAssignedNumbers,
  generateDefaultSubscriptionPlans,
  generateDefaultUsers,
  generateFreshBusinessData,
} from './seedGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DB_FILE_PATH = path.resolve(__dirname, '../../data/collectiq-db.json');

export interface PersistedDatabase {
  version: number;
  updatedAt: string;
  preserved: {
    agencies?: typeof mockDb.agencies;
    assignedNumbers?: typeof mockDb.assignedNumbers;
    subscriptionPlans?: typeof mockDb.subscriptionPlans;
    agencySubscriptions?: typeof mockDb.agencySubscriptions;
    credentialAuditLogs?: typeof mockDb.credentialAuditLogs;
    users: typeof mockDb.users;
    telephonyConfig: {
      numbers: typeof telephonyStore.numbers;
      endpoints: typeof telephonyStore.endpoints;
      compliance: typeof telephonyStore.compliance;
      dndList: string[];
      applicationId: string;
      walletBalanceInr: number;
    };
  };
  business: {
    agents: typeof mockDb.agents;
    fos: typeof mockDb.fos;
    accounts: typeof mockDb.accounts;
    notes: typeof mockDb.notes;
    callLogs: typeof mockDb.callLogs;
    ptpHistory: typeof mockDb.ptpHistory;
    allocations: typeof mockDb.allocations;
    documents: typeof mockDb.documents;
    tasks: typeof mockDb.tasks;
    payments: typeof mockDb.payments;
    history: typeof mockDb.history;
    modules: typeof mockDb.modules;
    notifications: typeof mockDb.notifications;
    liveActivity: typeof mockDb.liveActivity;
    calls: typeof telephonyStore.calls;
    campaigns: typeof telephonyStore.campaigns;
    portfolios?: typeof mockDb.portfolios;
  };
}

export function snapshotDatabase(): PersistedDatabase {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    preserved: {
      agencies: mockDb.agencies,
      assignedNumbers: mockDb.assignedNumbers,
      subscriptionPlans: mockDb.subscriptionPlans,
      agencySubscriptions: mockDb.agencySubscriptions,
      credentialAuditLogs: mockDb.credentialAuditLogs,
      users: mockDb.users,
      telephonyConfig: {
        numbers: telephonyStore.numbers,
        endpoints: telephonyStore.endpoints,
        compliance: telephonyStore.compliance,
        dndList: Array.from(telephonyStore.dndList),
        applicationId: telephonyStore.applicationId,
        walletBalanceInr: telephonyStore.walletBalanceInr,
      },
    },
    business: {
      agents: mockDb.agents,
      fos: mockDb.fos,
      accounts: mockDb.accounts,
      notes: mockDb.notes,
      callLogs: mockDb.callLogs,
      ptpHistory: mockDb.ptpHistory,
      allocations: mockDb.allocations,
      documents: mockDb.documents,
      tasks: mockDb.tasks,
      payments: mockDb.payments,
      history: mockDb.history,
      modules: mockDb.modules,
      notifications: mockDb.notifications,
      liveActivity: mockDb.liveActivity,
      calls: telephonyStore.calls,
      campaigns: telephonyStore.campaigns,
      portfolios: mockDb.portfolios,
    },
  };
}

export function saveDatabase(snap?: PersistedDatabase): void {
  const dir = path.dirname(DB_FILE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = snap || snapshotDatabase();
  const tmpPath = `${DB_FILE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE_PATH);
}

export function applySnapshotToMemory(db: PersistedDatabase): void {
  const defaultAgencies = generateDefaultAgencies();
  mockDb.agencies =
    Array.isArray(db.preserved.agencies) && db.preserved.agencies.length > 0
      ? db.preserved.agencies
      : defaultAgencies;
  if (!mockDb.agencies.some((a) => a.id === 'ag-test' || a.agencyName === 'Test Recovery Agency')) {
    const testAg = defaultAgencies.find((a) => a.id === 'ag-test');
    if (testAg) mockDb.agencies.push(testAg);
  }
  mockDb.subscriptionPlans =
    Array.isArray(db.preserved.subscriptionPlans) && db.preserved.subscriptionPlans.length > 0
      ? db.preserved.subscriptionPlans
      : generateDefaultSubscriptionPlans();
  mockDb.agencySubscriptions =
    Array.isArray(db.preserved.agencySubscriptions) && db.preserved.agencySubscriptions.length > 0
      ? db.preserved.agencySubscriptions
      : generateDefaultAgencySubscriptions();
  mockDb.credentialAuditLogs = Array.isArray(db.preserved.credentialAuditLogs)
    ? db.preserved.credentialAuditLogs
    : [];

  mockDb.users = db.preserved.users.map((u) => {
    if (u.role === 'Super Admin') {
      return { ...u, agencyId: null };
    }
    if (u.agencyId === undefined) {
      return { ...u, agencyId: mockDb.agencies[0]?.id || 'ag-1' };
    }
    return u;
  });

  if (Array.isArray(db.preserved.assignedNumbers) && db.preserved.assignedNumbers.length > 0) {
    mockDb.assignedNumbers = db.preserved.assignedNumbers;
  } else {
    const defaultNums = generateDefaultAssignedNumbers();
    const seen = new Set(defaultNums.map((n) => n.phoneNumber));
    const now = new Date().toISOString();
    for (const u of mockDb.users) {
      if (u.role !== 'Super Admin' && u.assignedMobileNumber && u.agencyId && !seen.has(u.assignedMobileNumber)) {
        seen.add(u.assignedMobileNumber);
        defaultNums.push({
          id: `num-mig-${u.id}`,
          phoneNumber: u.assignedMobileNumber,
          agencyId: u.agencyId,
          assignedUserId: u.id,
          status: 'active',
          assignedBy: 'usr-0',
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    mockDb.assignedNumbers = defaultNums;
  }

  // Ensure ANV Communications (ag-1796452962677) / ajay@gmail.com is linked to +917965862088
  const anvAdmin = mockDb.users.find(
    (u) => u.email.toLowerCase() === 'ajay@gmail.com' || u.id === 'usr-1796452962677',
  );
  if (anvAdmin && anvAdmin.agencyId) {
    const now = new Date().toISOString();
    const existing = mockDb.assignedNumbers.find((n) => n.phoneNumber === '+917965862088');
    if (existing) {
      existing.agencyId = anvAdmin.agencyId;
      existing.assignedUserId = anvAdmin.id;
      existing.status = 'active';
      existing.updatedAt = now;
    } else {
      mockDb.assignedNumbers.push({
        id: `num-anv-${Date.now()}`,
        phoneNumber: '+917965862088',
        agencyId: anvAdmin.agencyId,
        assignedUserId: anvAdmin.id,
        status: 'active',
        assignedBy: 'usr-0',
        createdAt: now,
        updatedAt: now,
      });
    }
    anvAdmin.assignedMobileNumber = '+917965862088';
  }
  telephonyStore.numbers = db.preserved.telephonyConfig.numbers;
  telephonyStore.endpoints = db.preserved.telephonyConfig.endpoints;
  telephonyStore.compliance = db.preserved.telephonyConfig.compliance;
  telephonyStore.dndList = new Set(db.preserved.telephonyConfig.dndList);
  telephonyStore.applicationId = db.preserved.telephonyConfig.applicationId;
  telephonyStore.walletBalanceInr = db.preserved.telephonyConfig.walletBalanceInr;

  mockDb.agents = db.business.agents;
  mockDb.fos = db.business.fos;
  mockDb.accounts = db.business.accounts;
  mockDb.notes = db.business.notes;
  mockDb.callLogs = db.business.callLogs;
  mockDb.ptpHistory = db.business.ptpHistory;
  mockDb.allocations = db.business.allocations;
  mockDb.documents = db.business.documents;
  mockDb.tasks = db.business.tasks;
  mockDb.payments = db.business.payments;
  mockDb.history = db.business.history;
  mockDb.modules = db.business.modules;
  mockDb.notifications = db.business.notifications;
  mockDb.liveActivity = db.business.liveActivity;
  telephonyStore.calls = db.business.calls;
  telephonyStore.campaigns = db.business.campaigns;
  mockDb.portfolios =
    Array.isArray(db.business.portfolios) && db.business.portfolios.length > 0
      ? db.business.portfolios
      : createDefaultPortfolios();
}

export function initPersistence(): void {
  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      applySnapshotToMemory(parsed);
      return;
    } catch (err) {
      console.warn('[DB] Could not parse existing DB file, re-seeding:', err);
    }
  }
  const fresh = generateFreshBusinessData({ count: 300, seed: 20261204 });
  mockDb.agencies = generateDefaultAgencies();
  mockDb.assignedNumbers = generateDefaultAssignedNumbers();
  mockDb.subscriptionPlans = generateDefaultSubscriptionPlans();
  mockDb.agencySubscriptions = generateDefaultAgencySubscriptions();
  mockDb.users = generateDefaultUsers();
  mockDb.agents = fresh.agents;
  mockDb.fos = fresh.fos;
  mockDb.accounts = fresh.accounts;
  mockDb.notes = fresh.notes;
  mockDb.callLogs = fresh.callLogs;
  mockDb.ptpHistory = fresh.ptpHistory;
  mockDb.allocations = fresh.allocations;
  mockDb.documents = fresh.documents;
  mockDb.tasks = fresh.tasks;
  mockDb.payments = fresh.payments;
  mockDb.history = fresh.history;
  mockDb.modules = fresh.modules;
  mockDb.notifications = fresh.notifications;
  mockDb.liveActivity = fresh.liveActivity;
  telephonyStore.calls = fresh.calls;
  saveDatabase();
}
