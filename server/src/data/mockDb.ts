import bcrypt from 'bcryptjs';
import {
  Account,
  AccountDocument,
  AccountNote,
  ActiveCallItem,
  ActivityFeedItem,
  Agency,
  AgencySubscription,
  AgentPerformance,
  AllocationHistoryEntry,
  AssignedNumber,
  CallLogEntry,
  CredentialAuditLog,
  DeviceItem,
  DispositionCode,
  DpCodeMetric,
  FosOfficer,
  HistoryEvent,
  ModuleItem,
  NotificationItem,
  PaymentRecord,
  PortfolioConfig,
  PtpRecord,
  ScreenShareItem,
  SubscriptionPlan,
  TaskItem,
  User,
} from '../types.ts';
import { generateDefaultSubscriptionPlans } from './seedGenerator.ts';

const SOURCES = ['In-House Dialer', 'Field App', 'Web Portal', 'WhatsApp Bot', 'Partner API'];
const CAMPAIGNS = ['Q4-Prime-Recovery', 'Auto-Loan-90+', 'CreditCard-Early', 'SME-WorkingCap', 'Personal-XSell'];
const GROUPS = ['North-A', 'West-B', 'South-C', 'East-D', 'Enterprise'];
const BUCKETS = ['B0 (1-30)', 'B1 (31-60)', 'B2 (61-90)', 'B3 (91-120)', 'B4 (120+)'];
const TCLS = ['TCL-Tier1', 'TCL-Tier2', 'TCL-VIP', 'TCL-Standard'];
const VINTAGES = ['0-3M', '3-6M', '6-12M', '12-24M', '24M+'];

const DISPOSITIONS: DispositionCode[] = ['PTP', 'CBK', 'BPTP', 'LPTP', 'PAID', 'NC', 'RNR', 'DISP'];
const DP_CODE_LABELS: Record<DispositionCode, string> = {
  PTP: 'Promise to Pay',
  CBK: 'Callback',
  BPTP: 'Broken PTP',
  LPTP: 'Late PTP',
  PAID: 'Paid / Settled',
  NC: 'Not Contactable',
  RNR: 'Ring No Response',
  DISP: 'Disputed',
};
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

export const mockDb = {
  agencies: [] as Agency[],
  assignedNumbers: [] as AssignedNumber[],
  subscriptionPlans: generateDefaultSubscriptionPlans() as SubscriptionPlan[],
  agencySubscriptions: [] as AgencySubscription[],
  credentialAuditLogs: [] as CredentialAuditLog[],
  users: [superAdminUser] as User[],
  agents: [] as AgentPerformance[],
  fos: [] as FosOfficer[],
  accounts: [] as Account[],
  portfolios: [] as PortfolioConfig[],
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
    return {
      sources: SOURCES,
      campaigns: CAMPAIGNS,
      groups: GROUPS,
      buckets: BUCKETS,
      tcls: TCLS,
      fos: this.fos.map((f) => f.name),
    };
  },
  computeDpFlows(accounts: Account[]): DpCodeMetric[] {
    const total = accounts.length || 1;
    return DISPOSITIONS.map((code, idx) => {
      const matching = accounts.filter((a) => a.disposition === code);
      const amount = matching.reduce((sum, a) => sum + a.overdueAmount, 0);
      return {
        code,
        label: DP_CODE_LABELS[code],
        count: matching.length,
        amount,
        percentage: accounts.length === 0 ? 0 : Number(((matching.length / total) * 100).toFixed(1)),
        color: FLOW_COLORS[idx % FLOW_COLORS.length],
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
