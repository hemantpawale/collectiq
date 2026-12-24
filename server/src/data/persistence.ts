import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { mockDb } from './mockDb.ts';
import { DEFAULT_ROLE_DIAL_POLICY, telephonyStore } from '../telephony/store.ts';
import { generateDefaultSubscriptionPlans } from './seedGenerator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DB_FILE_PATH = process.env.DB_FILE_PATH
  ? path.resolve(process.env.DB_FILE_PATH)
  : fs.existsSync('/var/data')
    ? '/var/data/collectiq-db.json'
    : path.resolve(__dirname, '../../data/collectiq-db.json');

export interface PersistedDatabase {
  version: number;
  purgedV2?: boolean;
  purgedPortfolioV3?: boolean;
  updatedAt: string;
  preserved: {
    agencies?: typeof mockDb.agencies;
    assignedNumbers?: typeof mockDb.assignedNumbers;
    agencyVoiceConfigs?: typeof mockDb.agencyVoiceConfigs;
    subscriptionPlans?: typeof mockDb.subscriptionPlans;
    agencySubscriptions?: typeof mockDb.agencySubscriptions;
    credentialAuditLogs?: typeof mockDb.credentialAuditLogs;
    userTourProgress?: typeof mockDb.userTourProgress;
    sessions?: typeof mockDb.sessions;
    passwordResetTokens?: typeof mockDb.passwordResetTokens;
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
    portfolioExpiryHistory?: typeof mockDb.portfolioExpiryHistory;
    dpCodes?: typeof mockDb.dpCodes;
    portfolioValues?: typeof mockDb.portfolioValues;
    portfolioValueHistory?: typeof mockDb.portfolioValueHistory;
    allocationBatches?: typeof mockDb.allocationBatches;
    batchAllocationHistory?: typeof mockDb.batchAllocationHistory;
    revertPolicies?: typeof mockDb.revertPolicies;
    revertPolicyRuns?: typeof mockDb.revertPolicyRuns;
    dataVisibilityRules?: typeof mockDb.dataVisibilityRules;
    campaignFormats?: typeof mockDb.campaignFormats;
    manualFormats?: typeof mockDb.manualFormats;
    uploadJobs?: typeof mockDb.uploadJobs;
    auditLogs?: typeof mockDb.auditLogs;
    allocationFeedback?: typeof mockDb.allocationFeedback;
    allocationWindows?: typeof mockDb.allocationWindows;
    dataRequests?: typeof mockDb.dataRequests;
    dataGrants?: typeof mockDb.dataGrants;
    allocationPermissions?: typeof mockDb.allocationPermissions;
    rawWebhookEvents?: typeof telephonyStore.rawWebhookEvents;
    fieldVisits?: typeof mockDb.fieldVisits;
    fieldVisitDetailUpdates?: typeof mockDb.fieldVisitDetailUpdates;
    fieldVisitPhotos?: typeof mockDb.fieldVisitPhotos;
    fieldVisitExportJobs?: typeof mockDb.fieldVisitExportJobs;
    voiceControlledTests?: typeof mockDb.voiceControlledTests;
    voiceCostLedger?: typeof mockDb.voiceCostLedger;
    followUpTasks?: typeof mockDb.followUpTasks;
    paymentBatches?: typeof mockDb.paymentBatches;
    paymentReversals?: typeof mockDb.paymentReversals;
    autoDialQueues?: typeof mockDb.autoDialQueues;
    scheduledShuffleJobs?: typeof mockDb.scheduledShuffleJobs;
    employeeInvoices?: typeof mockDb.employeeInvoices;
    agencySettings?: typeof mockDb.agencySettings;
    callbackReminders?: typeof mockDb.callbackReminders;
    screenShareSessions?: typeof mockDb.screenShareSessions;
    roleCallingPermissions?: typeof mockDb.roleCallingPermissions;
  };
}

export function snapshotDatabase(): PersistedDatabase {
  return {
    version: 2,
    purgedV2: true,
    purgedPortfolioV3: true,
    updatedAt: new Date().toISOString(),
    preserved: {
      agencies: mockDb.agencies,
      assignedNumbers: mockDb.assignedNumbers,
      agencyVoiceConfigs: mockDb.agencyVoiceConfigs,
      subscriptionPlans: mockDb.subscriptionPlans,
      agencySubscriptions: mockDb.agencySubscriptions,
      credentialAuditLogs: mockDb.credentialAuditLogs,
      userTourProgress: mockDb.userTourProgress,
      sessions: mockDb.sessions,
      passwordResetTokens: mockDb.passwordResetTokens,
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
      portfolioExpiryHistory: mockDb.portfolioExpiryHistory,
      dpCodes: mockDb.dpCodes,
      portfolioValues: mockDb.portfolioValues,
      portfolioValueHistory: mockDb.portfolioValueHistory,
      allocationBatches: mockDb.allocationBatches,
      batchAllocationHistory: mockDb.batchAllocationHistory,
      revertPolicies: mockDb.revertPolicies,
      revertPolicyRuns: mockDb.revertPolicyRuns,
      dataVisibilityRules: mockDb.dataVisibilityRules,
      campaignFormats: mockDb.campaignFormats,
      manualFormats: mockDb.manualFormats,
      uploadJobs: mockDb.uploadJobs,
      auditLogs: mockDb.auditLogs,
      allocationFeedback: mockDb.allocationFeedback,
      allocationWindows: mockDb.allocationWindows,
      dataRequests: mockDb.dataRequests,
      dataGrants: mockDb.dataGrants,
      allocationPermissions: mockDb.allocationPermissions,
      rawWebhookEvents: telephonyStore.rawWebhookEvents,
      fieldVisits: mockDb.fieldVisits,
      fieldVisitDetailUpdates: mockDb.fieldVisitDetailUpdates,
      fieldVisitPhotos: mockDb.fieldVisitPhotos,
      fieldVisitExportJobs: mockDb.fieldVisitExportJobs,
      voiceControlledTests: mockDb.voiceControlledTests,
      voiceCostLedger: mockDb.voiceCostLedger,
      followUpTasks: mockDb.followUpTasks,
      paymentBatches: mockDb.paymentBatches,
      paymentReversals: mockDb.paymentReversals,
      autoDialQueues: mockDb.autoDialQueues,
      scheduledShuffleJobs: mockDb.scheduledShuffleJobs,
      employeeInvoices: mockDb.employeeInvoices,
      agencySettings: mockDb.agencySettings,
      callbackReminders: mockDb.callbackReminders,
      screenShareSessions: mockDb.screenShareSessions,
      roleCallingPermissions: mockDb.roleCallingPermissions,
    },
  };
}

let pendingSaveTimer: NodeJS.Timeout | null = null;

export function scheduleSaveDatabase(delayMs = 200): void {
  if (pendingSaveTimer) clearTimeout(pendingSaveTimer);
  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null;
    try {
      saveDatabase();
    } catch (err) {
      console.error('[DB] Scheduled save failed:', err);
    }
  }, delayMs);
}

let pgPool: Pool | null = null;
let lastPgSavePromise: Promise<void> = Promise.resolve();
let lastPgSaveError: string | null = null;
let lastPgSavedAt: string | null = null;
let knownNonZeroAgencies = false;

export function getPersistenceDiagnostics() {
  return {
    storageMode: getStorageMode(),
    dbHost: getMaskedDatabaseHost(),
    lastPgSaveError,
    lastPgSavedAt,
    knownNonZeroAgencies,
  };
}

export function getStorageMode(): 'postgresql' | 'persistent-disk' | 'ephemeral-json' {
  if (process.env.DATABASE_URL) return 'postgresql';
  if (fs.existsSync('/var/data')) return 'persistent-disk';
  return 'ephemeral-json';
}

function getPgPool(): Pool | null {
  const connStr = process.env.DATABASE_URL?.trim();
  if (!connStr) return null;
  if (!pgPool) {
    const needsSsl =
      process.env.NODE_ENV === 'production' ||
      connStr.includes('render.com') ||
      connStr.includes('sslmode=require');
    pgPool = new Pool({
      connectionString: connStr,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ...(needsSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
  }
  return pgPool;
}

export function getMaskedDatabaseHost(): string {
  const connStr = process.env.DATABASE_URL?.trim();
  if (!connStr) return 'none (local-json)';
  try {
    const parsed = new URL(connStr);
    return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}/${parsed.pathname.replace(/^\//, '')}`;
  } catch {
    return 'configured-postgres';
  }
}

export function getTableRowCounts() {
  return {
    agencies: mockDb.agencies.filter((a) => !a.deletedAt).length,
    users: mockDb.users.filter((u) => !u.deletedAt).length,
    accounts: mockDb.accounts.filter((a) => !a.deletedAt).length,
    portfolios: mockDb.portfolios.length,
    calls: telephonyStore.calls.length,
    auditLogs: mockDb.auditLogs.length,
  };
}

export async function checkPostgresHealth(): Promise<{ connected: boolean; error?: string }> {
  const pool = getPgPool();
  if (!pool) return { connected: false };
  try {
    await pool.query('SELECT 1');
    return { connected: true };
  } catch (err) {
    return { connected: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function flushPostgresSave(): Promise<void> {
  await lastPgSavePromise;
}

export function saveDatabase(snap?: PersistedDatabase): void {
  const data = snap || snapshotDatabase();

  // Guard against accidental blank-slate overwrite of non-empty agency data
  const incomingAgenciesCount = Array.isArray(data.preserved?.agencies) ? data.preserved.agencies.length : 0;
  if (knownNonZeroAgencies && incomingAgenciesCount === 0) {
    console.error('[DB][CRITICAL_GUARD] Refusing to overwrite non-empty agencies with 0 agencies.');
    return;
  }
  if (incomingAgenciesCount > 0) {
    knownNonZeroAgencies = true;
  }

  const dir = path.dirname(DB_FILE_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${DB_FILE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_FILE_PATH);

  const pool = getPgPool();
  if (pool) {
    lastPgSavePromise = lastPgSavePromise
      .then(() =>
        pool.query(
          `INSERT INTO solvance_kv_state (id, payload, updated_at)
           VALUES ('primary', $1::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          [JSON.stringify(data)],
        ),
      )
      .then(() => {
        lastPgSaveError = null;
        lastPgSavedAt = new Date().toISOString();
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        lastPgSaveError = msg;
        console.error('[DB][Postgres] Failed to persist snapshot:', msg);
      });
  }
}

export async function saveDatabaseAsync(snap?: PersistedDatabase): Promise<void> {
  saveDatabase(snap);
  await lastPgSavePromise;
  if (lastPgSaveError) {
    throw new Error(`PostgreSQL persistence failed: ${lastPgSaveError}`);
  }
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
  mockDb.userTourProgress = [];
  mockDb.sessions = [];
  mockDb.passwordResetTokens = [];
  mockDb.subscriptionPlans = generateDefaultSubscriptionPlans();
  mockDb.users = [superAdmin];
  mockDb.agents = [];
  mockDb.fos = [];
  mockDb.accounts = [];
  mockDb.portfolios = [];
  mockDb.dpCodes = [];
  mockDb.portfolioValues = [];
  mockDb.portfolioValueHistory = [];
  mockDb.allocationBatches = [];
  mockDb.batchAllocationHistory = [];
  mockDb.revertPolicies = [];
  mockDb.revertPolicyRuns = [];
  mockDb.dataVisibilityRules = [];
  mockDb.campaignFormats = [];
  mockDb.manualFormats = [];
  mockDb.uploadJobs = [];
  mockDb.auditLogs = [];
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
  telephonyStore.rawWebhookEvents = [];
}

export function applySnapshotToMemory(db: PersistedDatabase): void {
  if (!db.preserved || !db.business) {
    console.warn('[DB] Snapshot missing preserved/business sections; preserving in-memory state.');
    return;
  }

  mockDb.agencies = Array.isArray(db.preserved.agencies) ? db.preserved.agencies : [];
  if (mockDb.agencies.length > 0) {
    knownNonZeroAgencies = true;
  }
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
  mockDb.userTourProgress = Array.isArray(db.preserved.userTourProgress)
    ? db.preserved.userTourProgress
    : [];
  mockDb.sessions = Array.isArray(db.preserved.sessions) ? db.preserved.sessions : [];
  mockDb.passwordResetTokens = Array.isArray(db.preserved.passwordResetTokens)
    ? db.preserved.passwordResetTokens
    : [];
  // Ensure Pro plan exists if upgrading from 3-plan seed without clobbering custom edits
  const defaultPlans = generateDefaultSubscriptionPlans();
  if (!mockDb.subscriptionPlans.some((p) => p.id === 'plan-pro')) {
    const proDefault = defaultPlans.find((p) => p.id === 'plan-pro');
    if (proDefault) {
      mockDb.subscriptionPlans.splice(2, 0, proDefault);
    }
  }
  for (const ag of mockDb.agencies) {
    if (!ag.subscriptionStatus) {
      const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === ag.id);
      if (sub && sub.subscriptionStatus !== 'suspended') {
        const plan = mockDb.subscriptionPlans.find((p) => p.id === sub.planId);
        ag.subscriptionStatus = 'active';
        ag.planId = sub.planId;
        ag.planName = plan?.planName || ag.planName || null;
        ag.planStartDate = sub.startDate;
        ag.renewalDate = sub.endDate;
        ag.seatsTotal = sub.customMaxSeats;
      } else {
        ag.subscriptionStatus = 'pending';
        ag.planId = null;
        ag.planName = null;
      }
    }
  }
  mockDb.users =
    Array.isArray(db.preserved.users) && db.preserved.users.length > 0
      ? db.preserved.users
      : [createOnlySuperAdminUser()];

  if (db.preserved.telephonyConfig) {
    telephonyStore.numbers = db.preserved.telephonyConfig.numbers || telephonyStore.numbers;
    const savedEndpoints = (db.preserved.telephonyConfig.endpoints || []).filter(
      (ep) => ep.endpointId !== 'vobiz-ep-01' && !ep.endpointId?.startsWith('mock-'),
    );
    telephonyStore.endpoints =
      savedEndpoints.length > 0 ? savedEndpoints : telephonyStore.endpoints;
    const savedCompliance = (db.preserved.telephonyConfig.compliance || {}) as unknown as Record<string, unknown>;
    const envForcesTest = (process.env.DIAL_MODE || '').trim().toLowerCase() === 'test';
    const migratedDialMode = envForcesTest ? 'test' : savedCompliance.dialMode === 'test' ? 'test' : 'live';
    const { dialAllowListOnly: _dropGuard, dialAllowList: _dropAllowList, ...cleanSavedCompliance } = savedCompliance;
    telephonyStore.compliance = {
      ...telephonyStore.compliance,
      ...cleanSavedCompliance,
      dialMode: migratedDialMode,
      enforceCallingHours: typeof savedCompliance.enforceCallingHours === 'boolean' ? savedCompliance.enforceCallingHours : false,
      testAllowList: Array.isArray(savedCompliance.testAllowList)
        ? (savedCompliance.testAllowList as unknown[]).map((v) => String(v))
        : telephonyStore.compliance.testAllowList,
      roleDialPolicy: {
        ...DEFAULT_ROLE_DIAL_POLICY,
        ...((savedCompliance.roleDialPolicy as Record<string, { canDial: boolean; freeDial: boolean }>) || {}),
      },
    };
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
  telephonyStore.calls = (Array.isArray(db.business.calls) ? db.business.calls : []).map((call) => {
    const rawStatus = call.recordingStatus;
    const normalizedRecordingStatus =
      rawStatus === 'ready'
        ? 'available'
        : rawStatus === 'invalid'
          ? 'failed'
          : rawStatus === 'none'
            ? 'not_recorded'
            : rawStatus || (call.recordingReady ? 'available' : 'not_recorded');
    return {
      ...call,
      internalCallId: call.internalCallId || call.callUuid,
      providerCallId: call.providerCallId || call.vobizCallUuid,
      billableSeconds: call.billableSeconds ?? call.billsec ?? call.talkSeconds ?? call.durationSec ?? 0,
      recordingProviderId: call.recordingProviderId || call.recordingId,
      recordingAttempts: call.recordingAttempts ?? 0,
      lastError: call.lastError || call.recordingValidationError,
      recordingStatus: normalizedRecordingStatus,
    };
  });
  telephonyStore.campaigns = Array.isArray(db.business.campaigns) ? db.business.campaigns : [];
  telephonyStore.rawWebhookEvents = Array.isArray(db.business.rawWebhookEvents)
    ? db.business.rawWebhookEvents
    : [];
  mockDb.portfolios = Array.isArray(db.business.portfolios) ? db.business.portfolios : [];
  mockDb.portfolioExpiryHistory = Array.isArray(db.business.portfolioExpiryHistory)
    ? db.business.portfolioExpiryHistory
    : [];
  mockDb.dpCodes = Array.isArray(db.business.dpCodes) ? db.business.dpCodes : [];
  mockDb.portfolioValues = Array.isArray(db.business.portfolioValues) ? db.business.portfolioValues : [];
  mockDb.portfolioValueHistory = Array.isArray(db.business.portfolioValueHistory)
    ? db.business.portfolioValueHistory
    : [];
  mockDb.allocationBatches = Array.isArray(db.business.allocationBatches) ? db.business.allocationBatches : [];
  mockDb.batchAllocationHistory = Array.isArray(db.business.batchAllocationHistory)
    ? db.business.batchAllocationHistory
    : [];
  mockDb.revertPolicies = Array.isArray(db.business.revertPolicies) ? db.business.revertPolicies : [];
  mockDb.revertPolicyRuns = Array.isArray(db.business.revertPolicyRuns) ? db.business.revertPolicyRuns : [];
  mockDb.dataVisibilityRules = Array.isArray(db.business.dataVisibilityRules) ? db.business.dataVisibilityRules : [];
  mockDb.campaignFormats = Array.isArray(db.business.campaignFormats) ? db.business.campaignFormats : [];
  mockDb.manualFormats = Array.isArray(db.business.manualFormats) ? db.business.manualFormats : [];
  mockDb.uploadJobs = Array.isArray(db.business.uploadJobs) ? db.business.uploadJobs : [];
  mockDb.auditLogs = Array.isArray(db.business.auditLogs) ? db.business.auditLogs : [];
  mockDb.allocationFeedback = Array.isArray(db.business.allocationFeedback)
    ? db.business.allocationFeedback
    : [];
  mockDb.allocationWindows = Array.isArray(db.business.allocationWindows)
    ? db.business.allocationWindows
    : [];
  mockDb.dataRequests = Array.isArray(db.business.dataRequests) ? db.business.dataRequests : [];
  mockDb.dataGrants = Array.isArray(db.business.dataGrants) ? db.business.dataGrants : [];
  mockDb.fieldVisits = Array.isArray(db.business.fieldVisits) ? db.business.fieldVisits : [];
  mockDb.fieldVisitDetailUpdates = Array.isArray(db.business.fieldVisitDetailUpdates)
    ? db.business.fieldVisitDetailUpdates
    : [];
  mockDb.fieldVisitPhotos = Array.isArray(db.business.fieldVisitPhotos) ? db.business.fieldVisitPhotos : [];
  mockDb.fieldVisitExportJobs = Array.isArray(db.business.fieldVisitExportJobs)
    ? db.business.fieldVisitExportJobs
    : [];
  mockDb.agencyVoiceConfigs = Array.isArray(db.preserved.agencyVoiceConfigs)
    ? db.preserved.agencyVoiceConfigs
    : [];
  mockDb.voiceControlledTests = Array.isArray(db.business.voiceControlledTests)
    ? db.business.voiceControlledTests
    : [];
  mockDb.voiceCostLedger = Array.isArray(db.business.voiceCostLedger)
    ? db.business.voiceCostLedger
    : [];
  mockDb.followUpTasks = Array.isArray(db.business.followUpTasks) ? db.business.followUpTasks : [];
  mockDb.paymentBatches = Array.isArray(db.business.paymentBatches) ? db.business.paymentBatches : [];
  mockDb.paymentReversals = Array.isArray(db.business.paymentReversals) ? db.business.paymentReversals : [];
  mockDb.autoDialQueues = Array.isArray(db.business.autoDialQueues) ? db.business.autoDialQueues : [];
  mockDb.scheduledShuffleJobs = Array.isArray(db.business.scheduledShuffleJobs)
    ? db.business.scheduledShuffleJobs
    : [];
  mockDb.employeeInvoices = Array.isArray(db.business.employeeInvoices) ? db.business.employeeInvoices : [];
  mockDb.agencySettings = Array.isArray(db.business.agencySettings) ? db.business.agencySettings : [];
  mockDb.callbackReminders = Array.isArray(db.business.callbackReminders) ? db.business.callbackReminders : [];
  mockDb.screenShareSessions = Array.isArray(db.business.screenShareSessions) ? db.business.screenShareSessions : [];
  mockDb.roleCallingPermissions = Array.isArray(db.business.roleCallingPermissions)
    ? db.business.roleCallingPermissions
    : [];
  if (db.business.allocationPermissions) {
    mockDb.allocationPermissions = {
      ...mockDb.allocationPermissions,
      ...db.business.allocationPermissions,
    };
  }
}

export function initPersistence(): void {
  if (fs.existsSync(DB_FILE_PATH)) {
    try {
      const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDatabase;
      applySnapshotToMemory(parsed);
      return;
    } catch (err) {
      const backupCorrupt = `${DB_FILE_PATH}.corrupt-${Date.now()}.bak`;
      try {
        fs.copyFileSync(DB_FILE_PATH, backupCorrupt);
        console.error(`[DB] Existing DB file unreadable; backed up to ${backupCorrupt} without overwriting:`, err);
      } catch {
        console.error('[DB] Existing DB file unreadable:', err);
      }
      if (mockDb.users.length === 0) {
        mockDb.users = [createOnlySuperAdminUser()];
      }
      return;
    }
  }
  resetMemoryToBlankSlate();
  saveDatabase();
}

export async function initPostgresPersistence(): Promise<void> {
  if (process.env.REQUIRE_POSTGRES === 'true' && !process.env.DATABASE_URL?.trim()) {
    throw new Error('[DB][Postgres] REQUIRE_POSTGRES=true but DATABASE_URL is missing. Refusing to start.');
  }
  const pool = getPgPool();
  if (!pool) {
    console.warn('[DB] DATABASE_URL not set; using file storage:', DB_FILE_PATH, getTableRowCounts());
    return;
  }
  const maskedHost = getMaskedDatabaseHost();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS solvance_kv_state (
      id TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agency_voice_configs (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL UNIQUE,
      callback_number TEXT,
      callback_verification_status TEXT NOT NULL DEFAULT 'unverified',
      callback_verification_method TEXT,
      callback_verification_evidence TEXT,
      callback_verified_at TIMESTAMPTZ,
      callback_verified_by TEXT,
      transfer_destination TEXT,
      transfer_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      transfer_require_policy BOOLEAN NOT NULL DEFAULT TRUE,
      provider_route TEXT NOT NULL DEFAULT 'vobiz',
      outbound_caller_id TEXT,
      outbound_identity_state TEXT NOT NULL DEFAULT 'pending_provider_setup',
      carrier_approval_doc_ref TEXT,
      outbound_identity_provider_reported TEXT,
      outbound_identity_verified_at TIMESTAMPTZ,
      outbound_identity_verified_by TEXT,
      inbound_forwarding JSONB NOT NULL DEFAULT '{}'::jsonb,
      jio_sip JSONB NOT NULL DEFAULT '{}'::jsonb,
      lender_policies JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_agency_voice_configs_agency ON agency_voice_configs (agency_id);

    CREATE TABLE IF NOT EXISTS voice_controlled_tests (
      id TEXT PRIMARY KEY,
      agency_id TEXT NOT NULL,
      provider_route TEXT NOT NULL,
      outbound_caller_id TEXT NOT NULL,
      test_target_number TEXT NOT NULL,
      call_attempt_id TEXT NOT NULL,
      provider_call_id TEXT,
      provider_reported_caller_id TEXT,
      caller_id_verified BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL,
      admin_confirmed_displayed_caller_id TEXT,
      confirmed_by TEXT,
      confirmed_at TIMESTAMPTZ,
      error_reason TEXT,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_voice_controlled_tests_agency ON voice_controlled_tests (agency_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS voice_cost_ledger (
      id TEXT PRIMARY KEY,
      call_attempt_id TEXT NOT NULL UNIQUE,
      call_uuid TEXT NOT NULL,
      parent_call_uuid TEXT,
      agency_id TEXT NOT NULL,
      lender_id TEXT,
      call_purpose TEXT NOT NULL,
      provider_route TEXT NOT NULL,
      leg_type TEXT NOT NULL,
      selected_outbound_identity TEXT,
      provider_call_id TEXT,
      provider_reported_caller_id TEXT,
      caller_id_verified BOOLEAN NOT NULL DEFAULT FALSE,
      status TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      answered_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      connected_seconds INTEGER NOT NULL DEFAULT 0,
      billed_seconds INTEGER NOT NULL DEFAULT 0,
      telecom_cost_inr NUMERIC(12,4),
      ai_voice_cost_inr NUMERIC(12,4),
      number_rental_cost_inr NUMERIC(12,4),
      transfer_cost_inr NUMERIC(12,4),
      total_cost_inr NUMERIC(12,4),
      cost_source TEXT NOT NULL DEFAULT 'unavailable',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_voice_cost_ledger_agency_route ON voice_cost_ledger (agency_id, provider_route, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_voice_cost_ledger_call_uuid ON voice_cost_ledger (call_uuid);
  `);
  const res = await pool.query<{ payload: PersistedDatabase }>(
    `SELECT payload FROM solvance_kv_state WHERE id = 'primary' LIMIT 1`,
  );
  if (res.rows.length > 0 && res.rows[0]?.payload) {
    applySnapshotToMemory(res.rows[0].payload);
    // Keep a local backup copy synced from Postgres
    try {
      const dir = path.dirname(DB_FILE_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(DB_FILE_PATH, JSON.stringify(res.rows[0].payload, null, 2), 'utf8');
    } catch {
      // ignore local cache write error when Postgres is primary
    }
    console.log(`[DB][Postgres] Connected to ${maskedHost}`, getTableRowCounts());
  } else {
    // If local JSON already has data (e.g. migrating from disk), preserve it instead of blanking
    if (fs.existsSync(DB_FILE_PATH)) {
      initPersistence();
    } else {
      resetMemoryToBlankSlate();
    }
    const snap = snapshotDatabase();
    await pool.query(
      `INSERT INTO solvance_kv_state (id, payload, updated_at)
       VALUES ('primary', $1::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(snap)],
    );
    console.log(`[DB][Postgres] Initialized primary snapshot on ${maskedHost}`, getTableRowCounts());
  }
}
