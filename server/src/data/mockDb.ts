import bcrypt from 'bcryptjs';
import {
  Account,
  AccountDocument,
  AccountNote,
  ActiveCallItem,
  ActivityFeedItem,
  Agency,
  AgencySettingsConfig,
  AgencySubscription,
  AgencyVoiceConfig,
  AgentPerformance,
  AllocationBatch,
  AllocationFeedback,
  AllocationHistoryEntry,
  AllocationPermissionMatrix,
  AllocationWindow,
  AssignedNumber,
  AuditLogEntry,
  AuthSession,
  AutoDialQueue,
  BatchAllocationHistoryEntry,
  CallLogEntry,
  CallbackReminder,
  CampaignFormat,
  CredentialAuditLog,
  DataGrant,
  DataRequest,
  DataVisibilityRule,
  DeviceItem,
  DpCodeConfig,
  DpCodeMetric,
  EmployeeInvoice,
  FieldVisit,
  FieldVisitDetailUpdate,
  FieldVisitExportJob,
  FieldVisitPhoto,
  FollowUpTask,
  FosOfficer,
  HistoryEvent,
  ManualFormat,
  ModuleItem,
  NotificationItem,
  PasswordResetToken,
  PaymentBatch,
  PaymentRecord,
  PaymentReversalRecord,
  PortfolioConfig,
  PortfolioExpiryHistory,
  PortfolioValueHistoryEntry,
  PortfolioValuesConfig,
  PtpRecord,
  RevertPolicy,
  RevertPolicyRun,
  RoleCallingPermissions,
  ScheduledShuffleJob,
  ScreenShareItem,
  ScreenShareSession,
  SubscriptionPlan,
  TaskItem,
  UploadJob,
  User,
  UserTourProgress,
  VoiceControlledTestCall,
  VoiceCostLedgerEntry,
} from '../types.ts';
import { generateDefaultSubscriptionPlans } from './seedGenerator.ts';

const VINTAGES = ['0-3M', '3-6M', '6-12M', '12-24M', '24M+'];

const FLOW_COLORS = [
  '#10B981',
  '#3B82F6',
  '#EF4444',
  '#F59E0B',
  '#8B5CF6',
  '#64748B',
  '#06B6D4',
  '#EC4899',
];

const nowIso = new Date().toISOString();
const superAdminUser: User = {
  id: 'usr-0',
  agencyId: null,
  name: 'Super Admin',
  email: 'superadmin@demo.com',
  passwordHash: bcrypt.hashSync('Demo@12345', 12),
  role: 'Super Admin',
  status: 'Available',
  appearance: 'light',
  team: 'Platform HQ',
  avatarInitials: 'SA',
  active: true,
  lastLogin: nowIso,
  hasCompletedOnboarding: true,
  createdAt: nowIso,
  updatedAt: nowIso,
};

export function generateDefaultDpCodes(): DpCodeConfig[] {
  const defaults: Omit<DpCodeConfig, 'id'>[] = [
    { code: 'PTP', label: 'Promise to Pay', category: 'PTP', color: '#10B981', requiresDate: true, requiresAmount: true, requiresRemark: false, isActive: true, sortOrder: 1 },
    { code: 'CBK', label: 'Callback', category: 'CBK', color: '#3B82F6', requiresDate: true, requiresAmount: false, requiresRemark: false, isActive: true, sortOrder: 2 },
    { code: 'BPTP', label: 'Broken PTP', category: 'BPTP', color: '#EF4444', requiresDate: false, requiresAmount: false, requiresRemark: false, isActive: true, sortOrder: 3 },
    { code: 'LPTP', label: 'Late PTP', category: 'LPTP', color: '#F59E0B', requiresDate: true, requiresAmount: true, requiresRemark: false, isActive: true, sortOrder: 4 },
    { code: 'RNR', label: 'Ring No Response', category: 'RNR', color: '#06B6D4', requiresDate: false, requiresAmount: false, requiresRemark: false, isActive: true, sortOrder: 5 },
    { code: 'WN', label: 'Wrong Number', category: 'Wrong Number', color: '#64748B', requiresDate: false, requiresAmount: false, requiresRemark: false, isActive: true, sortOrder: 6 },
    { code: 'DISP', label: 'Disputed', category: 'Dispute', color: '#EC4899', requiresDate: false, requiresAmount: false, requiresRemark: false, isActive: true, sortOrder: 7 },
    { code: 'PAID', label: 'Paid / Settled', category: 'Paid', color: '#8B5CF6', requiresDate: false, requiresAmount: true, requiresRemark: false, isActive: true, sortOrder: 8 },
  ];
  return defaults.map((d, idx) => ({ id: `dp-${idx + 1}`, ...d }));
}

export const mockDb = {
  agencies: [] as Agency[],
  assignedNumbers: [] as AssignedNumber[],
  subscriptionPlans: generateDefaultSubscriptionPlans() as SubscriptionPlan[],
  agencySubscriptions: [] as AgencySubscription[],
  credentialAuditLogs: [] as CredentialAuditLog[],
  userTourProgress: [] as UserTourProgress[],
  sessions: [] as AuthSession[],
  passwordResetTokens: [] as PasswordResetToken[],
  users: [superAdminUser] as User[],
  agents: [] as AgentPerformance[],
  fos: [] as FosOfficer[],
  accounts: [] as Account[],
  portfolios: [] as PortfolioConfig[],
  portfolioExpiryHistory: [] as PortfolioExpiryHistory[],
  dpCodes: [] as DpCodeConfig[],
  portfolioValues: [] as PortfolioValuesConfig[],
  portfolioValueHistory: [] as PortfolioValueHistoryEntry[],
  allocationBatches: [] as AllocationBatch[],
  batchAllocationHistory: [] as BatchAllocationHistoryEntry[],
  revertPolicies: [] as RevertPolicy[],
  revertPolicyRuns: [] as RevertPolicyRun[],
  dataVisibilityRules: [] as DataVisibilityRule[],
  campaignFormats: [] as CampaignFormat[],
  manualFormats: [] as ManualFormat[],
  uploadJobs: [] as UploadJob[],
  auditLogs: [] as AuditLogEntry[],
  allocationFeedback: [] as AllocationFeedback[],
  allocationWindows: [] as AllocationWindow[],
  dataRequests: [] as DataRequest[],
  dataGrants: [] as DataGrant[],
  allocationPermissions: {
    maxMonthsAgency: 6,
    maxExpiryDays: 90,
    maskSensitiveForEmployee: true,
    maskSensitiveForAgency: false,
    employeeExportEnabled: false,
    adminEditDeleteEnabled: true,
    updatedAt: nowIso,
    updatedBy: 'usr-0',
  } as AllocationPermissionMatrix,
  notes: [] as AccountNote[],
  callLogs: [] as CallLogEntry[],
  ptpHistory: [] as PtpRecord[],
  allocations: [] as AllocationHistoryEntry[],
  documents: [] as AccountDocument[],
  tasks: [] as TaskItem[],
  payments: [] as PaymentRecord[],
  history: [] as HistoryEvent[],
  modules: {
    'smart-rewards': [],
    'smart-rmi': [],
    assessment: [],
    milestone: [],
    'smart-obd': [],
    'portfolio-settings': [],
    'auto-allocation': [],
  } as Record<string, ModuleItem[]>,
  notifications: [] as NotificationItem[],
  activeCalls: [] as ActiveCallItem[],
  devices: [] as DeviceItem[],
  screenShares: [] as ScreenShareItem[],
  liveActivity: [] as ActivityFeedItem[],
  fieldVisits: [] as FieldVisit[],
  fieldVisitDetailUpdates: [] as FieldVisitDetailUpdate[],
  fieldVisitPhotos: [] as FieldVisitPhoto[],
  fieldVisitExportJobs: [] as FieldVisitExportJob[],
  agencyVoiceConfigs: [] as AgencyVoiceConfig[],
  voiceControlledTests: [] as VoiceControlledTestCall[],
  voiceCostLedger: [] as VoiceCostLedgerEntry[],
  followUpTasks: [] as FollowUpTask[],
  paymentBatches: [] as PaymentBatch[],
  paymentReversals: [] as PaymentReversalRecord[],
  autoDialQueues: [] as AutoDialQueue[],
  scheduledShuffleJobs: [] as ScheduledShuffleJob[],
  employeeInvoices: [] as EmployeeInvoice[],
  agencySettings: [] as AgencySettingsConfig[],
  callbackReminders: [] as CallbackReminder[],
  screenShareSessions: [] as ScreenShareSession[],
  roleCallingPermissions: [] as RoleCallingPermissions[],
  getBadgeCounts(agencyId?: string | null) {
    const matchAgency = (item: { agencyId?: string | null }) =>
      !agencyId ? true : (item.agencyId || 'ag-1') === agencyId;
    return {
      calls: this.activeCalls.filter(matchAgency).length,
      devices: this.devices.filter((d) => d.status === 'Online' && matchAgency(d)).length,
      screenShare: this.screenShares.filter(matchAgency).length,
      notifications: this.notifications.filter((n) => !n.read && matchAgency(n)).length,
    };
  },
  getFilterOptions() {
    const unique = (vals: string[]) => Array.from(new Set(vals.filter(Boolean)));
    return {
      sources: unique(this.accounts.map((a) => a.source)),
      campaigns: unique(this.accounts.map((a) => a.campaign)),
      groups: unique(this.accounts.map((a) => a.group)),
      buckets: unique(this.accounts.map((a) => a.bucket)),
      tcls: unique(this.accounts.map((a) => a.tcl)),
      fos: unique(this.fos.map((f) => f.name)),
    };
  },
  computeDpFlows(accounts: Account[]): DpCodeMetric[] {
    const total = accounts.length || 1;
    const activeCodes = this.dpCodes.filter((d) => d.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
    return activeCodes.map((dp) => {
      const matching = accounts.filter(
        (a) => a.disposition === dp.code || a.dpCode === dp.code,
      );
      const amount = matching.reduce((sum, a) => sum + a.overdueAmount, 0);
      return {
        code: dp.code,
        label: dp.label,
        count: matching.length,
        amount,
        percentage: accounts.length === 0 ? 0 : Number(((matching.length / total) * 100).toFixed(1)),
        color: dp.color,
      };
    });
  },
  computeDpVintage(accounts: Account[]): DpCodeMetric[] {
    const total = accounts.length || 1;
    return VINTAGES.map((vintage, idx) => {
      const matching = accounts.filter((a) => a.vintage === vintage);
      const amount = matching.reduce((sum, a) => sum + a.overdueAmount, 0);
      return {
        code: vintage,
        label: `Vintage ${vintage}`,
        count: matching.length,
        amount,
        percentage: accounts.length === 0 ? 0 : Number(((matching.length / total) * 100).toFixed(1)),
        color: FLOW_COLORS[idx % FLOW_COLORS.length],
      };
    });
  },
};
