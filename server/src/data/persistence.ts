import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { mockDb } from './mockDb.ts';
import { telephonyStore } from '../telephony/store.ts';
import { generateDefaultSubscriptionPlans } from './seedGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DB_FILE_PATH = path.resolve(__dirname, '../../data/collectiq-db.json');

export interface PersistedDatabase {
  version: number;
  purgedV2?: boolean;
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
    version: 2,
    purgedV2: true,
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

function createOnlySuperAdminUser() {
  const now = new Date().toISOString();
  const existing = mockDb.users.find((u) => u.email.toLowerCase() === 'superadmin@demo.com');
  if (existing) {
    return { ...existing, agencyId: null, role: 'Super Admin' as const, active: true };
  }
  return {
    id: 'usr-0',
    agencyId: null,
    name: 'Super Admin',
    email: 'superadmin@demo.com',
    passwordHash: bcrypt.hashSync('Demo@12345', 12),
    role: 'Super Admin' as const,
    status: 'Available' as const,
    appearance: 'light' as const,
    team: 'Platform HQ',
    avatarInitials: 'SA',
    active: true,
    lastLogin: now,
    hasCompletedOnboarding: true,
    createdAt: now,
    updatedAt: now,
  };
}

function resetMemoryToBlankSlate(): void {
  const superAdmin = createOnlySuperAdminUser();
  mockDb.agencies = [];
  mockDb.assignedNumbers = [];
  mockDb.agencySubscriptions = [];
  mockDb.credentialAuditLogs = [];
  mockDb.subscriptionPlans =
    mockDb.subscriptionPlans.length > 0
      ? mockDb.subscriptionPlans
      : generateDefaultSubscriptionPlans();
  mockDb.users = [superAdmin];
  mockDb.agents = [];
  mockDb.fos = [];
  mockDb.accounts = [];
  mockDb.portfolios = [];
  mockDb.notes = [];
  mockDb.callLogs = [];
  mockDb.ptpHistory = [];
  mockDb.allocations = [];
  mockDb.documents = [];
  mockDb.tasks = [];
  mockDb.payments = [];
  mockDb.history = [];
  mockDb.modules = {
    'smart-rewards': [],
    'smart-rmi': [],
    assessment: [],
    milestone: [],
    'smart-obd': [],
    'portfolio-settings': [],
    'auto-allocation': [],
  };
  mockDb.notifications = [];
  mockDb.activeCalls = [];
  mockDb.devices = [];
  mockDb.screenShares = [];
  mockDb.liveActivity = [];
  telephonyStore.calls = [];
  telephonyStore.campaigns = [];
}

export function applySnapshotToMemory(db: PersistedDatabase): void {
  if (!db.purgedV2) {
    // One-time complete purge of legacy mock/seed data
    if (Array.isArray(db.preserved?.subscriptionPlans) && db.preserved.subscriptionPlans.length > 0) {
      mockDb.subscriptionPlans = db.preserved.subscriptionPlans;
    }
    const oldSuper = db.preserved?.users?.find((u) => u.email.toLowerCase() === 'superadmin@demo.com');
    if (oldSuper) mockDb.users = [oldSuper];
    resetMemoryToBlankSlate();
    saveDatabase();
    return;
  }

  mockDb.agencies = Array.isArray(db.preserved.agencies) ? db.preserved.agencies : [];
  mockDb.assignedNumbers = Array.isArray(db.preserved.assignedNumbers)
    ? db.preserved.assignedNumbers
    : [];
  mockDb.subscriptionPlans =
    Array.isArray(db.preserved.subscriptionPlans) && db.preserved.subscriptionPlans.length > 0
      ? db.preserved.subscriptionPlans
      : generateDefaultSubscriptionPlans();
  mockDb.agencySubscriptions = Array.isArray(db.preserved.agencySubscriptions)
    ? db.preserved.agencySubscriptions
    : [];
  mockDb.credentialAuditLogs = Array.isArray(db.preserved.credentialAuditLogs)
    ? db.preserved.credentialAuditLogs
    : [];
  mockDb.users =
    Array.isArray(db.preserved.users) && db.preserved.users.length > 0
      ? db.preserved.users
      : [createOnlySuperAdminUser()];

  if (db.preserved.telephonyConfig) {
    telephonyStore.numbers = db.preserved.telephonyConfig.numbers || telephonyStore.numbers;
    telephonyStore.endpoints = db.preserved.telephonyConfig.endpoints || [];
    telephonyStore.compliance = db.preserved.telephonyConfig.compliance || telephonyStore.compliance;
    telephonyStore.dndList = new Set(db.preserved.telephonyConfig.dndList || []);
    telephonyStore.applicationId = db.preserved.telephonyConfig.applicationId || telephonyStore.applicationId;
    telephonyStore.walletBalanceInr = db.preserved.telephonyConfig.walletBalanceInr ?? telephonyStore.walletBalanceInr;
  }

  mockDb.agents = Array.isArray(db.business.agents) ? db.business.agents : [];
  mockDb.fos = Array.isArray(db.business.fos) ? db.business.fos : [];
  mockDb.accounts = Array.isArray(db.business.accounts) ? db.business.accounts : [];
  mockDb.notes = Array.isArray(db.business.notes) ? db.business.notes : [];
  mockDb.callLogs = Array.isArray(db.business.callLogs) ? db.business.callLogs : [];
  mockDb.ptpHistory = Array.isArray(db.business.ptpHistory) ? db.business.ptpHistory : [];
  mockDb.allocations = Array.isArray(db.business.allocations) ? db.business.allocations : [];
  mockDb.documents = Array.isArray(db.business.documents) ? db.business.documents : [];
  mockDb.tasks = Array.isArray(db.business.tasks) ? db.business.tasks : [];
  mockDb.payments = Array.isArray(db.business.payments) ? db.business.payments : [];
  mockDb.history = Array.isArray(db.business.history) ? db.business.history : [];
  mockDb.modules = db.business.modules || mockDb.modules;
  mockDb.notifications = Array.isArray(db.business.notifications) ? db.business.notifications : [];
  mockDb.liveActivity = Array.isArray(db.business.liveActivity) ? db.business.liveActivity : [];
  telephonyStore.calls = Array.isArray(db.business.calls) ? db.business.calls : [];
  telephonyStore.campaigns = Array.isArray(db.business.campaigns) ? db.business.campaigns : [];
  mockDb.portfolios = Array.isArray(db.business.portfolios) ? db.business.portfolios : [];
}

export function initPersistence(): void {
  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      applySnapshotToMemory(parsed);
      return;
    } catch (err) {
      console.warn('[DB] Could not parse existing DB file, initializing clean slate:', err);
    }
  }
  resetMemoryToBlankSlate();
  saveDatabase();
}
